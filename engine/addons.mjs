// Optional add-ons live with your work, not inside the package, so an upgrade or reinstall keeps them.
// Each has a committed manifest in addons/<name>/ (package.json and lockfile) and is installed into
// <workspace>/addons/<name>/. DRISHYAFORGE_ADDONS names another folder.
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {root, workspaceDir} from '../scripts/lib/workspace.mjs';

const checkName = (name) => {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error(`not an add-on name: ${name}`);
  return name;
};

/** Where an add-on is installed. */
export const addonDir = (name, env = process.env) =>
  path.join(env.DRISHYAFORGE_ADDONS ? path.resolve(env.DRISHYAFORGE_ADDONS) : path.join(workspaceDir(env), 'addons'), checkName(name));

/** The committed manifest the add-on is installed from. */
export const addonManifest = (name, engine = root) => path.join(engine, 'addons', checkName(name));

/** The file a package of the add-on resolves to, or null when it is not installed there. */
export const resolveAddon = (name, request, env = process.env) => {
  const dir = addonDir(name, env);
  if (!existsSync(path.join(dir, 'node_modules'))) return null;
  try { return createRequire(path.join(dir, 'package.json')).resolve(request); } catch { return null; }
};
