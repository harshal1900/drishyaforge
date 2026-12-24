// Consent, spending limits, the record of what was spent, and the one hook an embedding application uses to
// require customer credits. Every chargeable call is estimated, held, then reconciled or released. Voices,
// generation, transcription and frame review go through `spend` or `hold` here; the planner keeps its own daily
// limits (brain/state.mjs) and shares this record for the per-project cap.
//
// The hook (all methods may be async). It is bound to one customer by whoever creates it:
//   reserve({operationId, provider, kind, estimatedUsd}) -> {allowed: true, reservationId?} | {allowed: false, reason?}
//   reconcile({operationId, reservationId, provider, kind, estimatedUsd, actualUsd, estimated, outcome})
//       outcome: 'done' | 'failed' | 'unknown'. `estimated: true` when the service reported no cost.
//   release({operationId, reservationId, provider, kind, estimatedUsd, reason})   nothing was charged
//
// The local record holds provider names, kinds and amounts, never prompts or keys.
import {randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, rmdirSync, statSync} from 'node:fs';
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {writeJson} from '../store.mjs';
import {ws} from '../../scripts/lib/workspace.mjs';

export const MEDIA_CONSENT = 'send-media-requests';
const amount = (value, fallback) => (value !== undefined && value !== '' && Number(value) >= 0 && Number.isFinite(Number(value)) ? Number(value) : fallback);

/** Caps over every paid call, per project and per render job. Unset: none. Set but unreadable: nothing is allowed. */
const cap = (name, value) => (value === undefined || value === '' ? {} : {[name]: amount(value, 0)});
export const sharedCapsFromEnv = (env = {}) => ({
  ...cap('projectUsd', env.DRISHYAFORGE_PROJECT_BUDGET_USD),
  ...cap('jobUsd', env.DRISHYAFORGE_JOB_BUDGET_USD),
});

export const limitsFromEnv = (env = {}) => ({
  ...sharedCapsFromEnv(env),
  maxRequestUsd: amount(env.DRISHYAFORGE_MEDIA_MAX_COST_USD, 0.5),
  budgetUsd: amount(env.DRISHYAFORGE_MEDIA_BUDGET_USD, 5),
  timeoutMs: amount(env.DRISHYAFORGE_MEDIA_TIMEOUT_MS, 180_000) || 180_000,
  // What the budget covers: a UTC 'day' or 'month', or everything recorded. Anything else means everything.
  period: ['day', 'month'].includes(env.DRISHYAFORGE_MEDIA_BUDGET_PERIOD) ? env.DRISHYAFORGE_MEDIA_BUDGET_PERIOD : 'total',
});

/** Where the spending record lives: one folder per customer. A render worker sets it for the customer it serves. */
export const ledgerDirFromEnv = (env = {}) => env.DRISHYAFORGE_MEDIA_LEDGER_DIR || ws('providers');
const PERIOD_CHARS = {day: 10, month: 7, total: 0};

/** Data leaves this machine only after the person has configured consent. */
export const requireConsent = (env, what) => {
  if (env.DRISHYAFORGE_MEDIA_CONSENT !== MEDIA_CONSENT) {
    throw new EngineError('CONSENT_REQUIRED', `${what} would leave this machine; the person has to set DRISHYAFORGE_MEDIA_CONSENT=${MEDIA_CONSENT}`);
  }
};

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export const openLedger = (dir, {now = () => new Date().toISOString()} = {}) => {
  const file = path.join(dir, 'ledger.json');
  const lock = path.join(dir, 'ledger.lock');
  const entries = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).entries : []);
  const spent = (period = 'total', list = entries()) => {
    const chars = PERIOD_CHARS[period] ?? 0;
    const current = now().slice(0, chars);
    // Planner calls (`pool: 'model'`) have their own daily limits and are not part of the media budget.
    return list.reduce((sum, e) => sum + (e.pool !== 'model' && e.at.slice(0, chars) === current ? e.usd : 0), 0);
  };
  /** One writer at a time, so two processes cannot both fit under the budget. */
  const update = (change) => {
    mkdirSync(dir, {recursive: true});
    for (let i = 0; ; i++) {
      try { mkdirSync(lock); break; } catch (error) {
        if (error.code !== 'EEXIST' || i > 200) throw new EngineError('BUSY', 'the spending record is locked');
        try { if (Date.now() - statSync(lock).mtimeMs > 10_000) rmdirSync(lock); } catch { /* released meanwhile */ }
        pause(10);
      }
    }
    try {
      const list = entries();
      const result = change(list);
      writeJson(file, {schemaVersion: 1, entries: list});
      return result;
    } finally { rmdirSync(lock); }
  };
  return {
    entries, spent,
    reserve({provider, kind, usd, project, job, pool}, {maxRequestUsd, budgetUsd, period = 'total', projectUsd, jobUsd}) {
      if (usd > maxRequestUsd) throw new EngineError('BUDGET_EXCEEDED', `this request is estimated at $${usd.toFixed(4)}, above the per-request limit of $${maxRequestUsd}`);
      return update((list) => {
        if (pool !== 'model') {
          const used = spent(period, list);
          if (used + usd > budgetUsd + 1e-9) throw new EngineError('BUDGET_EXCEEDED', `the media budget of $${budgetUsd} would be exceeded ($${used.toFixed(4)} already used${period === 'total' ? '' : ` this ${period}`})`);
        }
        for (const [what, limit, value] of [['project', projectUsd, project], ['job', jobUsd, job]]) {
          if (limit === undefined || !value) continue;
          const used = list.reduce((sum, e) => sum + (e[what] === value ? e.usd : 0), 0);
          if (used + usd > limit + 1e-9) throw new EngineError('BUDGET_EXCEEDED', `the budget of $${limit} for this ${what} would be exceeded ($${used.toFixed(4)} already used)`);
        }
        const id = randomBytes(8).toString('hex');
        list.push({id, at: now(), provider, kind, usd, estimated: true, ...(project ? {project} : {}), ...(job ? {job} : {}), ...(pool ? {pool} : {})});
        return id;
      });
    },
    /** Replaces the held estimate with the reported cost, if there is one, and notes a call that did not succeed. */
    settle(id, usd, outcome = 'done') {
      const reported = usd >= 0 && Number.isFinite(usd);
      if (!reported && outcome === 'done') return;
      update((list) => {
        const entry = list.find((e) => e.id === id);
        if (entry) Object.assign(entry, reported ? {usd, estimated: false} : {}, outcome === 'done' ? {} : {outcome});
      });
    },
    release(id) { update((list) => { const at = list.findIndex((e) => e.id === id); if (at >= 0) list.splice(at, 1); }); },
  };
};

let processHook = null;
/** For a render worker that serves one customer per process: set before the job runs. */
export const setBillingHook = (hook) => { processHook = hook ?? null; };
const hookOf = (billing) => billing ?? processHook;
export const hasBillingHook = (billing) => !!hookOf(billing);

const notify = async (fn, data) => {
  // The provider already did (or did not do) the work; a failing hook must not lose the result. The local record still holds it.
  try { await fn?.(data); } catch (error) { console.error(`billing hook failed for operation ${data.operationId}: ${error.message}`); }
};

/** Holds the estimate, or refuses. Returns a plain object that can be saved and closed later, or null when free. */
export const hold = async ({ledger, limits, billing, env = {}}, {provider, kind, usd, project, job}) => {
  if (usd === 0) return null;
  if (!(usd > 0) || !Number.isFinite(usd)) throw new EngineError('PROVIDER_CONFIG', `no cost can be estimated for ${provider}; configure its price`);
  const hook = hookOf(billing);
  if (!hook && env.DRISHYAFORGE_BILLING_REQUIRED === 'yes') throw new EngineError('NOT_ENTITLED', 'this installation requires customer credits, and no billing hook is connected');
  const held = {operationId: randomBytes(12).toString('hex'), provider, kind, estimatedUsd: usd};
  held.ledgerId = ledger.reserve({provider, kind, usd, project, job}, limits);
  if (hook) {
    let verdict;
    try {
      verdict = await hook.reserve({operationId: held.operationId, provider, kind, estimatedUsd: usd});
    } catch (error) {
      ledger.release(held.ledgerId);
      throw error;
    }
    if (verdict?.allowed !== true) {
      ledger.release(held.ledgerId);
      throw new EngineError('QUOTA_EXCEEDED', verdict?.reason ?? 'there are not enough credits for this');
    }
    if (verdict.reservationId !== undefined) held.reservationId = verdict.reservationId;
  }
  return held;
};

/** `charged: false` releases the hold; otherwise it is reconciled with the reported cost, or the estimate. */
export const close = async ({ledger, billing}, held, {charged = true, costUsd, outcome = 'done', reason} = {}) => {
  if (!held) return;
  const hook = hookOf(billing);
  const {ledgerId, ...about} = held;
  if (!charged) {
    ledger.release(ledgerId);
    return notify(hook?.release?.bind(hook), {...about, reason: reason ?? 'not processed'});
  }
  const reported = costUsd >= 0 && Number.isFinite(costUsd);
  ledger.settle(ledgerId, costUsd, outcome);
  return notify(hook?.reconcile?.bind(hook), {...about, actualUsd: reported ? costUsd : held.estimatedUsd, estimated: !reported, outcome});
};

/** A synchronous chargeable request. A failure that cannot have been charged gives the money back. */
export const spend = async (account, charge, work) => {
  const held = await hold(account, charge);
  let result;
  try {
    result = await work();
  } catch (error) {
    await close(account, held, {charged: error.billable !== false, outcome: 'unknown', reason: error.message});
    // What a failed call may still be charged, for the project's own record.
    if (held && error.billable !== false) error.spent = {provider: held.provider, kind: held.kind, estimatedUsd: held.estimatedUsd};
    throw error;
  }
  await close(account, held, {costUsd: result?.costUsd});
  return result;
};
