// What one installation lets renders and uploads use: renders at once across workers, free disk, and bytes per
// project and per tenant. A tenant is one engine's projects folder. An unset limit does not apply.
import {lstatSync, readdirSync, statfsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {tryAcquire} from './render/lock.mjs';
import {EngineError} from './schema.mjs';

const GB = 1024 ** 3;
/** What a service open to others gets unless its operator says otherwise. */
export const REMOTE_LIMITS = {projectBytes: 10 * GB, tenantBytes: 50 * GB, maxRenders: 2};
export const MIN_FREE_BYTES = 512 * 1024 ** 2;
const NAMES = {projectBytes: 'DRISHYAFORGE_PROJECT_QUOTA_BYTES', tenantBytes: 'DRISHYAFORGE_TENANT_QUOTA_BYTES', maxRenders: 'DRISHYAFORGE_MAX_RENDERS'};

/** `0` switches a limit off; something that is not a number keeps the default rather than removing the limit. */
const setting = (value, fallback) => (value === undefined || value === '' || !(Number(value) >= 0) ? fallback : Number(value) || undefined);
export const limitsFromEnv = (env = process.env, defaults = {}) =>
  Object.fromEntries(Object.entries(NAMES).map(([key, name]) => [key, setting(env[name], defaults[key])]));

/** Bytes of the files under a folder. Links are not followed; a file removed meanwhile counts as nothing. */
export const folderBytes = (dir) => {
  let entries;
  try { entries = readdirSync(dir, {withFileTypes: true}); } catch (error) { if (error.code === 'ENOENT') return 0; throw error; }
  return entries.reduce((sum, entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sum + folderBytes(file);
    if (!entry.isFile()) return sum;
    try { return sum + lstatSync(file).size; } catch (error) { if (error.code === 'ENOENT') return sum; throw error; }
  }, 0);
};

export const isInside = (dir, file) => {
  const relative = path.relative(path.resolve(dir), path.resolve(file));
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

/**
 * Refuses when `adding` more bytes would not fit, or when a full quota leaves no room for anything new. A `temporary`
 * file is the one being added and will be removed, so where it already lies in a folder it is counted once.
 */
export const checkQuota = ({limits, tenantDir, projectDir, adding = 0, temporary}) => {
  for (const [scope, dir, limit] of [['project', projectDir, limits.projectBytes], ['tenant', tenantDir, limits.tenantBytes]]) {
    if (!limit || !dir) continue;
    const used = folderBytes(dir) - (temporary && isInside(dir, temporary) ? lstatSync(temporary).size : 0);
    if (used >= limit || used + adding > limit) throw new EngineError('QUOTA_EXCEEDED', `the ${scope} storage quota of ${limit} bytes is full (${used} used); remove old exports or projects`);
  }
};

/** Bytes this user may still write on the disk holding `dir`, or null where the system cannot say. */
export const freeBytes = (dir) => {
  try { const {bavail, bsize} = statfsSync(dir); return bavail * bsize; } catch { return null; }
};

export const checkDisk = (dir, {need = MIN_FREE_BYTES, free = freeBytes} = {}) => {
  const left = free(dir);
  if (left !== null && left < need) throw new EngineError('DISK_FULL', `only ${left} bytes are free on the disk and ${need} are needed`);
};

/**
 * One of `count` places shared by every render worker on this machine. Answers the function that gives it back, or
 * null once `stopped` says the wait is over. A place held by a process that has gone is taken over.
 */
export const renderSlot = async ({count, dir = path.join(tmpdir(), 'drishyaforge-render-slots'), stopped = () => false, delayMs = 500}) => {
  if (!count) return () => {};
  for (;;) {
    if (stopped()) return null;
    for (let i = 0; i < count; i++) {
      const release = tryAcquire(dir, `slot-${i}`);
      if (release) return release;
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs * (0.5 + Math.random())));
  }
};
