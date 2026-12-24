// Where your own work lives: episodes, outputs, history, preferences and cache. Never inside the engine's tracked folders.
// Default: workspace/ in this folder (ignored by Git). To put it elsewhere, set DRISHYAFORGE_WORKSPACE
// or write {"workspace": "/path/to/folder"} in drishyaforge.local.json (also ignored).
// Installed under node_modules, the next install would delete anything in the package, so both belong to the folder the
// first command ran in: drishyaforge-workspace/ there, and drishyaforge.local.json there.
import {existsSync, mkdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const installed = root.split(path.sep).includes('node_modules');
// Passed on in the environment, because the engine starts its own programs with the package as their current folder.
if (installed) process.env.DRISHYAFORGE_PROJECT_DIR ||= process.cwd();

/** True for workspace/ and for folders that neither contain the repository nor sit elsewhere inside it. */
export const allowedWorkspace = (repo, dir, p = path) => {
  // Across Windows drives `relative` answers with an absolute path, which means "not related".
  const within = (from, to) => { const r = p.relative(from, to); return r === '..' || r.startsWith(`..${p.sep}`) || p.isAbsolute(r) ? null : r; };
  if (within(dir, repo) !== null) return false;
  const inside = within(repo, dir);
  return inside === null || inside.split(p.sep)[0] === 'workspace';
};

export const workspaceDir = (env = process.env) => {
  const base = installed ? env.DRISHYAFORGE_PROJECT_DIR || process.env.DRISHYAFORGE_PROJECT_DIR : root;
  const settings = path.join(base, 'drishyaforge.local.json');
  const chosen = env.DRISHYAFORGE_WORKSPACE || (existsSync(settings) ? JSON.parse(readFileSync(settings, 'utf8')).workspace : '') || (installed ? 'drishyaforge-workspace' : 'workspace');
  const dir = path.resolve(base, chosen);
  if (!allowedWorkspace(root, dir)) throw new Error(`The workspace must be ${installed ? 'a folder outside the installed package' : 'workspace/ or a folder outside the repository'}, not ${dir}`);
  return dir;
};

export const ws = (p = '.') => path.resolve(workspaceDir(), p);
/** Narration, sounds and copied pictures: everything the renderer reads. Safe to delete. */
export const publicDir = () => ws('cache/public');
/**
 * The downloaded voice model (about 330 MB). A checkout keeps it in tts/models; an installed package keeps it with your
 * work, where reinstalling or upgrading the package does not delete it. DRISHYAFORGE_MODELS names another folder.
 */
export const voiceModelDir = (env = process.env, {isInstalled = installed, engine = root} = {}) => (env.DRISHYAFORGE_MODELS ? path.resolve(env.DRISHYAFORGE_MODELS)
  : isInstalled ? path.join(workspaceDir(env), 'models') : path.join(engine, 'tts', 'models'));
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
