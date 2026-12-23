// What routing remembers between requests: money reserved and spent per day, how each model has done, and which
// providers are failing. Counts and amounts only, never project text.
import {mkdirSync, readFileSync, renameSync, rmSync, statSync} from 'node:fs';
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {writeJson} from '../store.mjs';

export const OUTCOMES = ['ok', 'invalid', 'refused', 'truncated', 'lowConfidence', 'error'];
export const BREAKER = {threshold: 3, cooldownMs: 60_000, maxCooldownMs: 15 * 60_000};
const KEPT_DAYS = 31;
const DECAY_AT = 200; // counts are halved here, so an old record cannot outweigh what happens now
const STALE_LOCK_MS = 30_000;
const LOCK_WAIT_MS = 5_000;
// Refusals to serve at all. Other 4xx answers are about one request or one model, not the provider.
const PROVIDER_FAULTS = new Set([401, 402, 403]);

const empty = () => ({version: 1, days: {}, models: {}, providers: {}});

/** State that lasts as long as the process. */
export const memoryState = () => {
  const state = empty();
  return {read: () => structuredClone(state), update: (change) => change(state)};
};

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** A lock directory: creating it is atomic across processes. A holder that died is replaced after a while. */
const withLock = (lock, run) => {
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try { mkdirSync(lock); break; } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        if (Date.now() - statSync(lock).mtimeMs > STALE_LOCK_MS) {
          const dead = `${lock}.${process.pid}.stale`;
          renameSync(lock, dead); // only one process wins the rename
          rmSync(dead, {recursive: true, force: true});
          continue;
        }
      } catch { /* released or taken over meanwhile */ }
      if (Date.now() > deadline) throw new EngineError('BRAIN_STATE', 'the routing state is locked by another process');
      sleep(5 + Math.random() * 10);
    }
  }
  try { return run(); } finally { rmSync(lock, {recursive: true, force: true}); }
};

/** State shared by every process that uses `file`. A damaged file is an error, so spending is never forgotten. */
export const fileState = (file) => {
  const read = () => {
    let text;
    try { text = readFileSync(file, 'utf8'); } catch (error) {
      if (error.code === 'ENOENT') return empty();
      throw new EngineError('BRAIN_STATE', 'the routing state cannot be read');
    }
    try {
      const value = JSON.parse(text);
      if (value?.version === 1 && value.days && value.models && value.providers) return value;
    } catch { /* reported below */ }
    throw new EngineError('BRAIN_STATE', 'the routing state is damaged; move it aside to start again');
  };
  return {
    read,
    update: (change) => {
      mkdirSync(path.dirname(file), {recursive: true});
      return withLock(`${file}.lock`, () => {
        const state = read();
        const result = change(state);
        writeJson(file, state);
        return result;
      });
    },
  };
};

const dayOf = (now) => new Date(now).toISOString().slice(0, 10); // days are UTC

/**
 * Holds `usd` against the day (and the project's share of it) before a call. Throws BRAIN_BUDGET without holding
 * anything if a limit would be passed. `settle(actual)` replaces the held amount with what the call cost; a call
 * that is never settled (failed, abandoned, or the process died) stays counted at its worst case.
 */
export const reserve = (store, {usd, key = '', limits = {}, now = Date.now()}) => {
  const day = dayOf(now), project = `p:${key}`;
  if (limits.perDayUsd === undefined && limits.perProjectDayUsd === undefined) return {settle: () => {}};
  // A rounding allowance, so that a limit can be used up exactly.
  const passes = (total, limit) => limit !== undefined && total > limit + 1e-12;
  store.update((state) => {
    const spent = state.days[day] ?? {total: 0, projects: {}};
    const mine = spent.projects[project] ?? 0;
    if (passes(spent.total + usd, limits.perDayUsd)) throw new EngineError('BRAIN_BUDGET', 'the daily model budget would be exceeded');
    if (passes(mine + usd, limits.perProjectDayUsd)) throw new EngineError('BRAIN_BUDGET', 'the daily model budget for this project would be exceeded');
    spent.total += usd;
    spent.projects[project] = mine + usd;
    state.days[day] = spent;
    for (const old of Object.keys(state.days).sort().slice(0, -KEPT_DAYS)) delete state.days[old];
  });
  return {
    settle: (actual) => store.update((state) => {
      const spent = state.days[day];
      if (!spent) return;
      spent.total = Math.max(0, spent.total + actual - usd);
      spent.projects[project] = Math.max(0, (spent.projects[project] ?? 0) + actual - usd);
    }),
  };
};

export const spentToday = (state, {key = '', now = Date.now()} = {}) => {
  const day = state.days[dayOf(now)];
  return {totalUsd: day?.total ?? 0, projectUsd: day?.projects[`p:${key}`] ?? 0};
};

export const modelKey = (provider, model) => `${provider}:${model}`;

/**
 * Records one call. `outcome` is one of OUTCOMES. An error counts against the provider's circuit breaker when it
 * looks like the provider's fault: after `threshold` in a row it is left alone for a while, longer each time.
 */
export const record = (store, {provider, model, outcome, latencyMs, costUsd = 0, status, retryable, now = Date.now(), breaker = BREAKER}) => {
  store.update((state) => {
    const key = modelKey(provider, model);
    const stats = state.models[key] ?? {calls: 0, costUsd: 0, latencyMs: null, ...Object.fromEntries(OUTCOMES.map((o) => [o, 0]))};
    if (stats.calls >= DECAY_AT) for (const k of ['calls', 'costUsd', ...OUTCOMES]) stats[k] /= 2;
    stats.calls += 1;
    stats[outcome] += 1;
    stats.costUsd += costUsd;
    if (Number.isFinite(latencyMs) && outcome !== 'error') stats.latencyMs = stats.latencyMs === null ? latencyMs : stats.latencyMs * 0.8 + latencyMs * 0.2;
    state.models[key] = stats;
    if (outcome !== 'error') delete state.providers[provider];
    else if (retryable || PROVIDER_FAULTS.has(status)) {
      const health = state.providers[provider] ?? {failures: 0, openUntil: 0};
      health.failures += 1;
      if (health.failures >= breaker.threshold) health.openUntil = now + Math.min(breaker.cooldownMs * 2 ** (health.failures - breaker.threshold), breaker.maxCooldownMs);
      state.providers[provider] = health;
    }
  });
};

/** True while the provider is being left alone. Afterwards calls are allowed; another failure doubles the wait. */
export const circuitOpen = (state, provider, now = Date.now()) => (state.providers[provider]?.openUntil ?? 0) > now;
