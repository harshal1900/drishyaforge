// Where an import that was rejected, or could not be cleared, is kept for a person to look at. Nothing here is an
// asset: no operation, render or download reads this folder. Files are renamed so nothing opens them by type.
import {randomBytes} from 'node:crypto';
import {appendFileSync, copyFileSync, createReadStream, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {EngineError} from '../schema.mjs';

const hashFile = async (file) => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
};

export const QUARANTINE_LIMITS = Object.freeze({files: 20, bytes: 512 * 1024 ** 2});
/** Refusals that say something about the file. Anything else (a full disk, a bug) is not the file's fault. */
export const QUARANTINE_CODES = Object.freeze(['BAD_MEDIA', 'FILE_REFUSED', 'SCAN_FAILED', 'RIGHTS_REFUSED']);

/** The quarantine folder, refused when something has replaced it with a link to elsewhere. */
const folder = (projectDir) => {
  const dir = path.join(projectDir, 'quarantine');
  const seen = lstatSync(dir, {throwIfNoEntry: false});
  if (seen && !seen.isDirectory()) throw new EngineError('NOT_AVAILABLE', 'the quarantine folder is not a folder; it was not touched');
  return dir;
};
const ENTRY = /^\d{17}-\d{6}-[0-9a-f]{6}$/;
const regular = (file) => lstatSync(file, {throwIfNoEntry: false})?.isFile() === true;

/** One record, or null. The id is the file's name, never what the file says, so it cannot point elsewhere. */
const read = (dir, id) => {
  const file = path.join(dir, `${id}.json`);
  if (!ENTRY.test(id) || !regular(file)) return null;
  try { return {...JSON.parse(readFileSync(file, 'utf8')), id}; } catch { return null; }
};

export const listQuarantine = (projectDir) => {
  const dir = folder(projectDir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => n.endsWith('.json')).flatMap((n) => read(dir, n.slice(0, -5)) ?? []).sort((a, b) => a.id.localeCompare(b.id));
};

const entryOf = (projectDir, id) => {
  const entry = read(folder(projectDir), String(id));
  if (!entry) throw new EngineError('NOT_FOUND', 'no such quarantine entry');
  return entry;
};

/** The held file of one entry, only when it is a plain file of that folder; null when nothing is held. */
export const heldFile = (projectDir, id) => {
  const file = path.join(folder(projectDir), `${entryOf(projectDir, id).id}.held`);
  return regular(file) ? file : null;
};

/** What is recorded about one entry, and whether its file is there. Never the file's contents. */
export const inspectQuarantine = async (projectDir, id) => {
  const entry = entryOf(projectDir, id), file = heldFile(projectDir, id);
  return {...entry, present: !!file, ...(file ? {bytesOnDisk: lstatSync(file).size, sha256: await hashFile(file)} : {})};
};

/** Who emptied or released what, kept beside the entries. */
export const auditQuarantine = (projectDir, event) => {
  const dir = folder(projectDir);
  mkdirSync(dir, {recursive: true, mode: 0o700});
  const file = path.join(dir, 'audit.log');
  const seen = lstatSync(file, {throwIfNoEntry: false});
  if (seen && !seen.isFile()) throw new EngineError('NOT_AVAILABLE', 'the quarantine log is not a file; nothing was changed');
  appendFileSync(file, `${JSON.stringify({at: new Date().toISOString(), ...event})}\n`, {mode: 0o600});
};

const drop = (projectDir, id) => {
  for (const suffix of ['.json', '.held']) rmSync(path.join(folder(projectDir), `${id}${suffix}`), {force: true});
};

/** A person's deletion of everything held, or of one entry. Returns how many entries went. */
export const purgeQuarantine = (projectDir, {entry, by = 'local'} = {}) => {
  const entries = entry === undefined ? listQuarantine(projectDir) : [entryOf(projectDir, entry)];
  for (const {id} of entries) {
    auditQuarantine(projectDir, {action: 'purge', id, by});
    drop(projectDir, id);
  }
  // A damaged record is listed nowhere, so emptying everything goes by name.
  const dir = folder(projectDir);
  if (entry === undefined && existsSync(dir)) {
    for (const name of readdirSync(dir)) if (ENTRY.test(name.replace(/\.(json|held)$/, '')) && /\.(json|held)$/.test(name)) rmSync(path.join(dir, name), {force: true});
  }
  return entries.length;
};

/** Removes an entry whose file passed a fresh import. */
export const releasedQuarantine = (projectDir, id, by) => {
  auditQuarantine(projectDir, {action: 'release', id: entryOf(projectDir, id).id, by});
  drop(projectDir, id);
};

/** Moves (`copy`: copies) a refused file in, with why. The oldest entries make room; an oversize file is only recorded. */
export const quarantine = (projectDir, file, {name, error, origin, copy = false}, limits = QUARANTINE_LIMITS) => {
  const dir = folder(projectDir);
  mkdirSync(dir, {recursive: true, mode: 0o700});
  const at = new Date().toISOString();
  const bytes = statSync(file).size;
  const held = bytes <= limits.bytes;
  const entries = listQuarantine(projectDir);
  let total = entries.reduce((n, e) => n + (e.held ? e.bytes : 0), 0);
  while (entries.length && (entries.length >= limits.files || total + (held ? bytes : 0) > limits.bytes)) {
    const old = entries.shift();
    total -= old.held ? old.bytes : 0;
    drop(projectDir, old.id);
  }
  // The count in the name keeps order when two arrive in the same millisecond.
  const number = Math.max(0, ...entries.map((e) => Number(e.id.split('-')[1]) || 0)) + 1;
  const id = `${at.replace(/\D/g, '')}-${String(number).padStart(6, '0')}-${randomBytes(3).toString('hex')}`;
  const target = path.join(dir, `${id}.held`);
  const entry = {id, at, name: String(name).slice(0, 120), extension: path.extname(file).toLowerCase(), bytes, held, origin, code: error.code, reason: String(error.message).slice(0, 300)};
  // Recorded first: a process killed between the two leaves an entry that can be purged, not an unlisted file.
  writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(entry, null, 2) + '\n');
  if (held) (copy ? copyFileSync : renameSync)(file, target);
  else if (!copy) rmSync(file, {force: true});
  return entry;
};
