// Which files an agent may import: only regular files under folders the person listed. Links are refused,
// so nothing placed in an allowed folder can lead the server elsewhere on the disk.
import {lstatSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {EngineError} from '../engine/schema.mjs';
import {ws} from '../scripts/lib/workspace.mjs';

export const importRoots = (env = process.env) => {
  const listed = (env.DRISHYAFORGE_IMPORT_ROOTS ?? '').split(path.delimiter).filter(Boolean);
  return listed.length ? listed.map((r) => path.resolve(r)) : [ws('inbox')];
};

const inside = (relative) => relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
const real = (file) => { try { return realpathSync(file); } catch { return null; } };
const refused = (message) => new EngineError('PATH_REFUSED', message);

/** The real path of an importable file. `file` is absolute, or relative to one of the roots. */
export const resolveImport = (file, roots) => {
  let allowed = false;
  for (const root of roots) {
    const base = path.resolve(root);
    const realBase = real(base);
    if (!realBase || realBase === path.parse(realBase).root) continue; // a whole disk is not an allowlist
    const requested = path.resolve(base, file);
    const relative = [base, realBase].map((r) => path.relative(r, requested)).find(inside);
    // Nothing outside the roots is even looked at, so the answer reveals nothing about other files.
    if (!relative) continue;
    allowed = true;
    if (relative.split(path.sep).some((part) => part.startsWith('.'))) throw refused('hidden files are not imported');
    const target = path.join(realBase, relative);
    let stat;
    try { stat = lstatSync(target); } catch { continue; }
    if (!stat.isFile() || stat.nlink > 1 || real(target) !== target) throw refused('only a regular file is imported: no links or folders');
    return target;
  }
  if (allowed) throw new EngineError('NOT_FOUND', 'no such file in the import folders');
  throw refused('the file is outside the import folders (see capabilities.importRoots)');
};
