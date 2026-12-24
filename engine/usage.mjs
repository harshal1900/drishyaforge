// What a project asked outside services to do and what it cost: provider names, kinds and amounts, never prompts
// or keys. Spending limits stay with providers/budget.mjs; this is the record that travels with a render.
import {existsSync, mkdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {acquireSync} from './render/lock.mjs';
import {writeJson} from './store.mjs';

const file = (projectDir) => path.join(projectDir, 'usage.json');
const money = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

export const readUsage = (projectDir) => (existsSync(file(projectDir)) ? JSON.parse(readFileSync(file(projectDir), 'utf8')).calls : []);

/** Adds one call, or completes the one with the same `jobId`. A failure to write never loses a paid result. */
export const recordUsage = (projectDir, {kind, provider, model, jobId, renderId, estimatedUsd, costUsd}) => {
  try {
    mkdirSync(projectDir, {recursive: true});
    const release = acquireSync(projectDir, 'usage');
    try {
      const calls = readUsage(projectDir);
      const found = jobId && calls.find((c) => c.jobId === jobId);
      if (found) found.costUsd = money(costUsd);
      else calls.push({at: new Date().toISOString(), kind, provider, ...(model ? {model} : {}), ...(jobId ? {jobId} : {}), ...(renderId ? {renderId} : {}), estimatedUsd: money(estimatedUsd), costUsd: money(costUsd)});
      writeJson(file(projectDir), {schemaVersion: 1, calls});
    } finally {
      release();
    }
  } catch (error) {
    console.error(`the usage record was not updated: ${error.message}`);
  }
};

/** For planRequest's `onUsage`: what a planning model consumed, whether or not its answer was used. */
export const planningUsage = (projectDir) => ({provider, costUsd, unconfirmedUsd}) =>
  recordUsage(projectDir, {kind: 'planning', provider, estimatedUsd: costUsd + unconfirmedUsd, costUsd: unconfirmedUsd ? undefined : costUsd});

/** Counts and sums by kind, or undefined when nothing was recorded. `renderId` keeps one render's calls only. */
export const usageSummary = (projectDir, {renderId} = {}) => {
  let calls;
  try { calls = readUsage(projectDir).filter((c) => !renderId || c.renderId === renderId); } catch { return undefined; }
  if (!calls.length) return undefined;
  const byKind = {};
  for (const c of calls) {
    const row = byKind[c.kind] ??= {calls: 0, providers: {}, estimatedUsd: 0, reportedUsd: 0, unreported: 0};
    row.calls++;
    row.providers[c.provider] = (row.providers[c.provider] ?? 0) + 1;
    row.estimatedUsd += c.estimatedUsd ?? 0;
    if (c.costUsd === null) row.unreported++; else row.reportedUsd += c.costUsd;
  }
  return {basis: renderId ? 'outside calls made by this render' : 'every outside call recorded for this project so far', byKind};
};
