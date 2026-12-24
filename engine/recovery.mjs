// Cleans up after processes that were killed: their partial files, work folders, locks, reservations and the exports
// of renders that never finished. It only removes names this engine makes for work in progress, and only once their
// owner is gone. Sources, revisions, recorded voices and finished exports are never candidates. Links are not followed.
import {existsSync, lstatSync, readdirSync, rmSync} from 'node:fs';
import path from 'node:path';
import {listJobs, updateJob} from './jobs.mjs';
import {folderBytes} from './limits.mjs';
import {ownedBy, writtenAt} from './owner.mjs';
import {QUOTA_DIR, reservations} from './quota.mjs';
import {pruneCache} from './render/cache.mjs';
import {ID} from './schema.mjs';

// What each kind of work in progress is called; the first group is the id of the process writing it.
const FILES = [
  /\.(\d+)\.[0-9a-f]{6}\.tmp$/, // records being replaced
  /\.(\d+)-[0-9a-f]{6}\.partial\.[a-z0-9]{1,5}$/, // segments, stills, sound, sources being copied
  /\.(\d+)\.partial$/, // voice takes
  /\.(\d+)-[0-9a-f]{8}\.lock$/,
];
const FOLDERS = /^(?:render|derive)-(\d+)-/;
/** Derivation folders made before their names carried a process id. */
const OLD_DERIVE = /^derive-[0-9a-f]{12}$/;
const DAY = 24 * 3600 * 1000;
const HELD = /^(\d{17}-\d{6}-[0-9a-f]{6})\.held$/;

export const autoRecovery = (env = process.env) => env.DRISHYAFORGE_AUTO_RECOVERY !== 'off';

const look = (file) => lstatSync(file, {throwIfNoEntry: false});
const names = (dir) => { const seen = look(dir); return seen?.isDirectory() ? readdirSync(dir) : []; };

const remover = (root, result) => (target, reason) => {
  const seen = look(target);
  if (!seen) return;
  const bytes = seen.isDirectory() ? folderBytes(target) : seen.size;
  try { rmSync(target, {recursive: true, force: true}); } catch (error) {
    result.skipped.push({path: path.relative(root, target), reason: error.code ?? 'could not be removed'});
    return;
  }
  result.removed.push({path: path.relative(root, target).split(path.sep).join('/'), reason, bytes});
  result.bytes += bytes;
};

const sweep = (dir, drop, probe, deep) => {
  for (const name of names(dir)) {
    const file = path.join(dir, name), seen = look(file);
    if (!seen || seen.isSymbolicLink()) continue;
    const gone = (pid) => !ownedBy(Number(pid), writtenAt(seen), probe);
    if (seen.isDirectory()) {
      const pid = FOLDERS.exec(name)?.[1];
      if (pid) { if (gone(pid)) drop(file, 'work folder of a stopped process'); }
      else if (OLD_DERIVE.test(name)) { if ((probe.now ?? Date.now()) - writtenAt(seen) > DAY) drop(file, 'old derivation folder'); }
      else if (deep) sweep(file, drop, probe, deep);
      continue;
    }
    const pid = FILES.map((pattern) => pattern.exec(name)?.[1]).find(Boolean);
    if (pid && gone(pid)) drop(file, name.endsWith('.lock') ? 'lock of a stopped process' : 'partial file of a stopped process');
  }
};

const report = () => ({removed: [], skipped: [], failedJobs: [], bytes: 0});

/**
 * One project. `cache` also drops everything a render can make again, except what a running render holds.
 * `probe` is passed to ownedBy (tests).
 */
export const recoverProject = (projectDir, {cache = false, probe = {}, result = report(), root = projectDir} = {}) => {
  const drop = remover(root, result);
  for (const job of listJobs(projectDir)) {
    let {state} = job;
    // A queued job nobody started waits for a worker and is left alone.
    if (job.stale) {
      state = updateJob(projectDir, job.id, {state: 'failed', problems: [{code: 'WORKER_LOST', message: 'the render process stopped unexpectedly'}]}).state;
      if (state === 'failed') result.failedJobs.push(job.id);
    }
    // Only a finished, successful job has files anyone can download.
    if (!['failed', 'cancelled'].includes(state) || (job.pid != null && job.pid !== process.pid && !job.stale && ownedBy(job.pid, Date.parse(job.endedAt ?? job.createdAt), probe))) continue;
    if (ID.test(job.id)) drop(path.join(projectDir, 'exports', job.id), 'files of a render that did not finish');
  }
  sweep(projectDir, drop, probe, false);
  for (const folder of ['jobs', 'revisions', 'sources', 'proxies']) sweep(path.join(projectDir, folder), drop, probe, false);
  sweep(path.join(projectDir, 'cache'), drop, probe, true);
  // A held file whose record was never written is listed nowhere and could not be purged.
  const quarantine = path.join(projectDir, 'quarantine');
  for (const name of names(quarantine)) {
    const id = HELD.exec(name)?.[1], seen = look(path.join(quarantine, name));
    if (id && seen && !existsSync(path.join(quarantine, `${id}.json`)) && (probe.now ?? Date.now()) - writtenAt(seen) > DAY) drop(path.join(quarantine, name), 'refused file without a record');
  }
  if (cache) {
    const dir = path.join(projectDir, 'cache');
    const before = folderBytes(dir);
    if (look(dir)?.isDirectory()) pruneCache(dir, {maxBytes: 0, maxAgeMs: 0, graceMs: 0});
    result.bytes += Math.max(0, before - folderBytes(dir));
  }
  return result;
};

/** Every project of a tenant folder (or one), and the reservations of stopped processes. */
export const recover = (tenantDir, {projectId, cache = false, probe = {}} = {}) => {
  const result = report();
  reservations(tenantDir, probe);
  sweep(path.join(tenantDir, QUOTA_DIR), remover(tenantDir, result), probe, false);
  for (const id of projectId === undefined ? names(tenantDir) : [projectId]) {
    const dir = path.join(tenantDir, id);
    if (!ID.test(id) || !look(dir)?.isDirectory() || !existsSync(path.join(dir, 'meta.json'))) continue;
    recoverProject(dir, {cache, probe, result, root: tenantDir});
  }
  return result;
};
