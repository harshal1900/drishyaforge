// Where an import that was rejected, or could not be cleared, is kept for a person to look at. Nothing here is an
// asset: no operation, render or download reads this folder. Files are renamed so nothing opens them by type.
import {randomBytes} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';

export const QUARANTINE_LIMITS = Object.freeze({files: 20, bytes: 512 * 1024 ** 2});
/** Refusals that say something about the file. Anything else (a full disk, a bug) is not the file's fault. */
export const QUARANTINE_CODES = Object.freeze(['BAD_MEDIA', 'FILE_REFUSED', 'SCAN_FAILED', 'RIGHTS_REFUSED']);

const folder = (projectDir) => path.join(projectDir, 'quarantine');

export const listQuarantine = (projectDir) => {
  const dir = folder(projectDir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => n.endsWith('.json')).flatMap((n) => {
    try { return [JSON.parse(readFileSync(path.join(dir, n), 'utf8'))]; } catch { return []; }
  }).sort((a, b) => a.id.localeCompare(b.id));
};

const drop = (projectDir, id) => {
  for (const suffix of ['.json', '.held']) rmSync(path.join(folder(projectDir), `${id}${suffix}`), {force: true});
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
  if (held) (copy ? copyFileSync : renameSync)(file, target);
  else if (!copy) rmSync(file, {force: true});
  const entry = {id, at, name: String(name).slice(0, 120), bytes, held, origin, code: error.code, reason: String(error.message).slice(0, 300)};
  writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(entry, null, 2) + '\n');
  return entry;
};

/** A person's deletion of everything held. Returns how many entries went. */
export const purgeQuarantine = (projectDir) => {
  const entries = listQuarantine(projectDir);
  for (const entry of entries) drop(projectDir, entry.id);
  return entries.length;
};
