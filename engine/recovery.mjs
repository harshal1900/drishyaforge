// Cleans up after processes that were killed: their partial files, work folders, locks, reservations and the exports
// of renders that never finished. It only removes names this engine makes for work in progress, and only once their
// owner is gone. Sources, revisions, recorded voices and finished exports are never candidates. Links are not followed.
// What another machine or container made is left alone, locks and reservations apart, unless a person asks
// (`elsewhere`) and it has not been written for a day.
import {existsSync, lstatSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {listJobs, updateJob} from './jobs.mjs';
import {folderBytes} from './limits.mjs';
import {elsewhere as foreign, OWNER, ownedBy, PLACE, QUIET_MS, writtenAt} from './owner.mjs';
import {QUOTA_DIR, reservations} from './quota.mjs';
import {pruneCache} from './render/cache.mjs';
import {ID} from './schema.mjs';

// What each kind of work in progress is called; the groups are the writer's process id and place (owner.mjs).
const FILES = [
  String.raw`\.${OWNER}\.[0-9a-f]{6}\.tmp$`, // records being replaced
  String.raw`\.${OWNER}-[0-9a-f]{6}\.partial\.[a-z0-9]{1,5}$`, // segments, stills, sound, sources being copied
  String.raw`\.${OWNER}\.partial$`, // voice takes
  String.raw`^tmp-${OWNER}-[0-9a-f]{8}\.(?:wav|json)$`, // waveforms being read
  String.raw`\.${OWNER}-[0-9a-f]{8}\.lock$`,
].map((source) => new RegExp(source));
const FOLDERS = new RegExp(`^(?:render|derive)-${OWNER}-`);
/** Folders in the system's temporary folder that hold a person's file while it is taken in. */
const TEMPORARY = new RegExp(`^df-(?:upload|remote|slides|release|pages)-(\\d+)_(${PLACE})-`);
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

/** The latest write anywhere in a folder: a folder's own time does not change when a file inside it grows. */
const newest = (target, seen) => (!seen.isDirectory() ? writtenAt(seen) : readdirSync(target).reduce((latest, name) => {
  const inner = look(path.join(target, name));
  return inner ? Math.max(latest, newest(path.join(target, name), inner)) : latest;
}, writtenAt(seen)));

const sweep = (dir, drop, probe, deep, asked = false) => {
  for (const name of names(dir)) {
    const file = path.join(dir, name), seen = look(file);
    if (!seen || seen.isSymbolicLink()) continue;
    const gone = ([, pid, place]) => {
      const lock = name.endsWith('.lock');
      // Only a held lock is kept fresh, so only a silent one can be judged from here without being asked.
      if (foreign(place) && !lock && !asked) return false;
      return !ownedBy(Number(pid), foreign(place) ? newest(file, seen) : writtenAt(seen), {...probe, place, ...(lock ? {foreignMs: QUIET_MS} : {})});
    };
    if (seen.isDirectory()) {
      const owner = FOLDERS.exec(name);
      if (owner) { if (gone(owner)) drop(file, 'work folder of a stopped process'); }
      else if (OLD_DERIVE.test(name)) { if ((probe.now ?? Date.now()) - writtenAt(seen) > DAY) drop(file, 'old derivation folder'); }
      else if (deep) sweep(file, drop, probe, deep, asked);
      continue;
    }
    const owner = FILES.map((pattern) => pattern.exec(name)).find(Boolean);
    if (owner && gone(owner)) drop(file, name.endsWith('.lock') ? 'lock of a stopped process' : 'partial file of a stopped process');
  }
};

const report = () => ({removed: [], skipped: [], failedJobs: [], bytes: 0});

/**
 * One project. `cache` also drops everything a render can make again, except what a running render holds.
 * `elsewhere` (a person's choice) includes what another machine or container left. `probe` is passed to ownedBy (tests).
 */
export const recoverProject = (projectDir, {cache = false, elsewhere = false, probe = {}, result = report(), root = projectDir} = {}) => {
  const drop = remover(root, result);
  for (const job of listJobs(projectDir)) {
    let {state} = job;
    // A queued job nobody started waits for a worker and is left alone.
    if (job.stale && (elsewhere || !foreign(job.place))) {
      state = updateJob(projectDir, job.id, {state: 'failed', problems: [{code: 'WORKER_LOST', message: 'the render process stopped unexpectedly'}]}).state;
      if (state === 'failed') result.failedJobs.push(job.id);
    }
    // Only a finished, successful job has files anyone can download.
    const ours = job.pid === process.pid && !foreign(job.place);
    if (!['failed', 'cancelled'].includes(state) || (job.pid != null && !ours && !job.stale && ownedBy(job.pid, Date.parse(job.endedAt ?? job.createdAt), {...probe, place: job.place}))) continue;
    if (ID.test(job.id)) drop(path.join(projectDir, 'exports', job.id), 'files of a render that did not finish');
  }
  sweep(projectDir, drop, probe, false, elsewhere);
  for (const folder of ['jobs', 'revisions', 'sources', 'proxies']) sweep(path.join(projectDir, folder), drop, probe, false, elsewhere);
  sweep(path.join(projectDir, 'cache'), drop, probe, true, elsewhere);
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

/** What a killed process of this machine left in the system's temporary folder. Run when servers and workers start. */
export const sweepTemporary = ({probe = {}, result = report()} = {}) => {
  const drop = remover(tmpdir(), result);
  for (const name of names(tmpdir())) {
    const owner = TEMPORARY.exec(name), seen = owner && look(path.join(tmpdir(), name));
    if (seen?.isDirectory() && !ownedBy(Number(owner[1]), writtenAt(seen), probe)) drop(path.join(tmpdir(), name), 'temporary files of a stopped process');
  }
  return result;
};

/** As above, for a caller that is starting up: never in the way of starting, and off with automatic recovery. */
export const sweepAtStart = (env = process.env) => {
  if (!autoRecovery(env)) return;
  try { sweepTemporary(); } catch (error) { console.error(`temporary files were not cleared: ${error.message}`); }
};

/** Every project of a tenant folder (or one), its reservations, fetched files and this machine's temporary folders. */
export const recover = (tenantDir, {projectId, cache = false, elsewhere = false, probe = {}} = {}) => {
  const result = report();
  reservations(tenantDir, probe);
  sweep(path.join(tenantDir, QUOTA_DIR), remover(tenantDir, result), probe, false, elsewhere);
  // A hosted tenant's outside-media folder counts against its quota and the tenant cannot empty it. A fetched file
  // is imported and removed within its request, so one still staged after a day was abandoned.
  const media = path.join(tenantDir, '.providers'), staging = path.join(media, 'staging');
  if (look(media)?.isDirectory()) {
    const drop = remover(tenantDir, result);
    sweep(media, drop, probe, true, elsewhere);
    for (const name of names(staging)) {
      const seen = look(path.join(staging, name));
      if (seen && !seen.isSymbolicLink() && (probe.now ?? Date.now()) - newest(path.join(staging, name), seen) > DAY) drop(path.join(staging, name), 'fetched file that was never imported');
    }
  }
  sweepTemporary({probe, result});
  // Asked for, the reusable voice takes go too: the projects that used them hold their own copies.
  if (cache) {
    const drop = remover(tenantDir, result), voice = path.join(media, 'voice');
    if (look(media)?.isDirectory() && look(voice)?.isDirectory()) for (const name of names(voice)) drop(path.join(voice, name), 'reusable voice take');
  }
  for (const id of projectId === undefined ? names(tenantDir) : [projectId]) {
    const dir = path.join(tenantDir, id);
    if (!ID.test(id) || !look(dir)?.isDirectory() || !existsSync(path.join(dir, 'meta.json'))) continue;
    // One damaged project must not stop the others, or turn another caller's quota answer into its parse error.
    try { recoverProject(dir, {cache, elsewhere, probe, result, root: tenantDir}); } catch (error) {
      result.skipped.push({path: id, reason: error.code ?? 'could not be read'});
    }
  }
  return result;
};
