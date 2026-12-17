// Where your own work lives: episodes, outputs, history, preferences and cache. Never inside the engine's tracked folders.
// Default: workspace/ in this folder (ignored by Git). To put it elsewhere, set DRISHYAFORGE_WORKSPACE
// or write {"workspace": "/path/to/folder"} in drishyaforge.local.json (also ignored).
import {existsSync, mkdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const root = fileURLToPath(new URL('../../', import.meta.url));

export const workspaceDir = (env = process.env) => {
  const settings = path.join(root, 'drishyaforge.local.json');
  const chosen = env.DRISHYAFORGE_WORKSPACE || (existsSync(settings) ? JSON.parse(readFileSync(settings, 'utf8')).workspace : '') || 'workspace';
  const dir = path.resolve(root, chosen);
  const inside = path.relative(root, dir);
  const outside = inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside);
  const wrapsRepository = !path.relative(dir, root).startsWith('..');
  if (wrapsRepository || (!outside && inside.split(path.sep)[0] !== 'workspace')) throw new Error(`The workspace must be workspace/ or a folder outside the repository, not ${dir}`);
  return dir;
};

export const ws = (p = '.') => path.resolve(workspaceDir(), p);
/** Narration, sounds and copied pictures: everything the renderer reads. Safe to delete. */
export const publicDir = () => ws('cache/public');
/** Finished videos, subtitles, thumbnails and checkpoints of one episode. */
export const outputDir = (id) => ws(`outputs/${id}`);

/** `episodes/<id>/…` and `outputs/<id>/…` mean inside the workspace; other paths are as typed. */
export const resolvePath = (p) => {
  const parts = String(p).replace(/\\/g, '/').replace(/^\.\//, '').split('/');
  if (parts[0] === 'episodes' && parts[2] === 'out') return path.join(outputDir(parts[1]), ...parts.slice(3));
  return ['episodes', 'outputs'].includes(parts[0]) ? ws(parts.join('/')) : path.resolve(p);
};

export const createWorkspace = () => {
  for (const sub of ['episodes', 'outputs', 'history', 'preferences', 'cache/public']) mkdirSync(ws(sub), {recursive: true});
  return workspaceDir();
};
