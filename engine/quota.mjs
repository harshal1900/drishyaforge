// Storage quotas as reservations. Before writing, a caller reserves room under a lock every process sharing the
// tenant folder takes, so two cannot both be told the same room is free. What is reserved and not yet written
// counts as used. A reservation whose process has gone is dropped by whoever next looks.
//   <tenant>/.quota/r-<id>.json   one live reservation
import {randomBytes} from 'node:crypto';
import {closeSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync, writeSync} from 'node:fs';
import path from 'node:path';
import {folderBytes, isInside} from './limits.mjs';
import {beat, ownedBy, PLACE, QUIET_MS, TAG, writtenAt} from './owner.mjs';
import {acquireSync} from './render/lock.mjs';
import {EngineError} from './schema.mjs';

export const QUOTA_DIR = '.quota';
/** Room a writer of unknown size keeps ahead of itself. */
export const HEADROOM = 64 * 1024 ** 2;
const RECORD = /^r-[0-9a-f]{16}\.json$/;

const sizeOf = (target) => {
  const seen = lstatSync(target, {throwIfNoEntry: false});
  return seen?.isDirectory() ? folderBytes(target) : seen?.isFile() ? seen.size : 0;
};

/** The reservations still held, after removing those of processes that have gone. */
export const reservations = (tenantDir, probe = {}) => {
  const dir = path.join(tenantDir, QUOTA_DIR);
  let names;
  try { names = readdirSync(dir).filter((n) => RECORD.test(n)); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  return names.flatMap((name) => {
    const file = path.join(dir, name);
    let record, seen;
    try { seen = statSync(file); record = JSON.parse(readFileSync(file, 'utf8')); } catch (error) {
      if (error.code === 'ENOENT') return [];
      // Records are written whole, so only a damaged one is unreadable JSON. A file that cannot be read is not judged.
      if (!(error instanceof SyntaxError)) throw error;
    }
    if (record && ownedBy(record.pid, writtenAt(seen), {...probe, place: record.place, foreignMs: QUIET_MS})) return [{...record, name}];
    rmSync(file, {force: true});
    return [];
  });
};

const written = (tenantDir, record) => Math.max(0, record.paths.reduce((sum, p) => sum + sizeOf(path.join(tenantDir, p)), 0) - record.base);
const outstanding = (tenantDir, record) => Math.max(0, record.bytes - written(tenantDir, record));

const UNLIMITED = Object.freeze({limited: false, written: () => 0, ensure: () => true, settle: () => {}, release: () => {}});

/**
 * Holds `bytes` of room for one writer, or throws QUOTA_EXCEEDED. `paths` are the files or folders it writes to, so
 * what is already on disk is not counted twice. `temporary` is a file being copied that will then be removed.
 * `recover()` is tried once before refusing. Answers {written, ensure, settle, release}; always release.
 */
export const reserve = ({limits, tenantDir, projectDir, bytes = 0, paths = [], temporary, recover, sizeFolder = folderBytes}) => {
  const scopes = [['project', projectDir, limits.projectBytes], ['tenant', tenantDir, limits.tenantBytes]].filter(([, where, limit]) => where && limit);
  if (!scopes.length) return UNLIMITED;
  const dir = path.join(tenantDir, QUOTA_DIR), name = `r-${randomBytes(8).toString('hex')}.json`, file = path.join(dir, name);
  const project = projectDir ? path.basename(projectDir) : null;
  const relative = paths.map((p) => path.relative(tenantDir, p));
  const record = {pid: process.pid, place: PLACE, project, bytes, paths: relative, base: paths.reduce((sum, p) => sum + sizeOf(p), 0)};
  // Whole or not at all: a reader must never see half a record and take it for a dead one.
  const save = () => {
    const partial = `${file}.${TAG}.${randomBytes(3).toString('hex')}.tmp`;
    writeFileSync(partial, JSON.stringify(record), {flag: 'wx'});
    renameSync(partial, file);
  };
  const locked = (work) => {
    mkdirSync(dir, {recursive: true});
    const unlock = acquireSync(dir, 'quota');
    try { return work(); } finally { unlock(); }
  };
  /** Each scope with what is used: files on disk and what others have yet to write. */
  const measure = () => {
    const others = reservations(tenantDir).filter((r) => r.name !== name);
    // What others have yet to write is read before the files are counted. They write without the lock, so bytes that
    // land in between are then counted twice (refusing early) and never missed (admitting past the quota).
    const owed = others.map((r) => ({project: r.project, bytes: outstanding(tenantDir, r)}));
    return scopes.map(([scope, where, limit]) => ({scope, limit,
      // The reservations' own records are bookkeeping, not the tenant's storage.
      used: sizeFolder(where, {skip: dir}) - (temporary && isInside(where, temporary) ? sizeOf(temporary) : 0)
        + owed.filter((r) => scope === 'tenant' || r.project === project).reduce((sum, r) => sum + r.bytes, 0)}));
  };
  const take = () => locked(() => {
    for (const {scope, used, limit} of measure()) {
      if (used >= limit || used + bytes > limit) throw new EngineError('QUOTA_EXCEEDED', `the ${scope} storage quota of ${limit} bytes is full (${used} used or reserved); remove old exports or projects`);
    }
    save();
  });
  try { take(); } catch (error) {
    if (error.code !== 'QUOTA_EXCEEDED' || !recover) throw error;
    recover();
    take();
  }
  const own = () => written(tenantDir, record);
  const stop = beat(file);
  return {
    limited: true,
    written: own,
    /** Keeps `headroom` ahead of what is written, as far as the quota allows. False: more is written than may be. */
    ensure: (headroom = HEADROOM) => locked(() => {
      const size = own();
      const allowed = Math.min(...measure().map(({used, limit}) => limit - used + size));
      if (allowed < size) return false;
      record.bytes = Math.min(size + headroom, allowed);
      save();
      return true;
    }),
    /** Nothing more will be written; what is on disk is all this holds. */
    settle: () => locked(() => { record.bytes = own(); save(); }),
    release: () => { stop(); rmSync(file, {force: true}); },
  };
};

/** Calls `exceeded` once a writer passes what the quota allows it. Answers the function that stops watching. */
export const watch = (hold, exceeded, ms = 250) => {
  if (!hold.limited) return () => {};
  const timer = setInterval(() => {
    let fits = true;
    try { fits = hold.ensure(); } catch (error) { console.error(`quota check failed: ${error.message}`); }
    if (!fits) { clearInterval(timer); exceeded(new EngineError('QUOTA_EXCEEDED', 'the storage quota filled while files were being written; they were stopped and removed')); }
  }, ms);
  return () => clearInterval(timer);
};

/** Copies exactly `bytes` into a new file, and stops as soon as the source turns out longer. */
export const copyExactly = (source, target, bytes, buffer = Buffer.alloc(1024 ** 2)) => {
  const from = openSync(source, 'r');
  let to, total = 0;
  try {
    to = openSync(target, 'wx');
    for (let n; (n = readSync(from, buffer, 0, buffer.length, null));) {
      if ((total += n) > bytes) break;
      for (let done = 0; done < n;) done += writeSync(to, buffer, done, n - done);
    }
  } finally {
    closeSync(from);
    if (to !== undefined) closeSync(to);
  }
  if (total !== bytes) { rmSync(target, {force: true}); throw new EngineError('BAD_SOURCE', 'the source changed while it was being copied'); }
};
