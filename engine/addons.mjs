// Optional add-ons live with your work, not inside the package, so an upgrade or reinstall keeps them.
// Each has a committed manifest in addons/<name>/ (package.json and lockfile) and is installed into
// <workspace>/addons/<name>/. DRISHYAFORGE_ADDONS names another folder.
// The voice (tts), mcp and capture add-ons used to be installed beside their code (<engine>/<name>/node_modules).
// Such an install is still used while the shared location has none.
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {createRequire, registerHooks} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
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

/** Every add-on this engine has a manifest for. */
export const addonNames = (engine = root) => {
  try { return readdirSync(path.join(engine, 'addons')).filter((name) => existsSync(path.join(engine, 'addons', name, 'package.json'))).sort(); } catch { return []; }
};

/** The folder an add-on's packages are loaded from: the shared location once installed, otherwise <engine>/<name>. */
export const addonBase = (name, env = process.env, engine = root) => {
  const dir = addonDir(name, env);
  return existsSync(path.join(dir, 'node_modules')) ? dir : path.join(engine, name);
};

/** The installed version of a package of an add-on, or null. */
export const addonVersion = (name, pkg, env = process.env, engine = root) => {
  try { return JSON.parse(readFileSync(path.join(addonBase(name, env, engine), 'node_modules', pkg, 'package.json'), 'utf8')).version; } catch { return null; }
};

let hooked;
const SCHEME = 'df-addon:';
/**
 * `import(request)` as if written inside the add-on's folder, with the same export conditions as any other import.
 * A plain `import` looks only beside the engine's own files, which is not where add-ons are installed.
 */
export const importAddon = (name, request, env = process.env) => {
  hooked ??= registerHooks({
    resolve(specifier, context, next) {
      if (!specifier.startsWith(SCHEME)) return next(specifier, context);
      const at = specifier.indexOf('?');
      return next(decodeURIComponent(specifier.slice(SCHEME.length, at)), {...context, parentURL: specifier.slice(at + 1)});
    },
  });
  return import(`${SCHEME}${encodeURIComponent(request)}?${pathToFileURL(path.join(addonBase(name, env), 'package.json')).href}`);
};

/**
 * What is installed against what the manifest asks for. `ok`: everything, at those versions. `installed`: at least
 * something is there. `differs` lists what a new engine version expects and the install does not have yet.
 */
export const addonState = (name, env = process.env, engine = root) => {
  let wanted = {};
  try { wanted = JSON.parse(readFileSync(path.join(addonManifest(name, engine), 'package.json'), 'utf8')).dependencies ?? {}; } catch { /* no manifest */ }
  const found = Object.entries(wanted).map(([pkg, version]) => [pkg, version, addonVersion(name, pkg, env, engine)]);
  const differs = found.filter(([, version, have]) => have !== version).map(([pkg, version, have]) => `${pkg} ${have ?? 'missing'}, expected ${version}`);
  return {ok: found.length > 0 && !differs.length, installed: found.some(([, , have]) => have), differs};
};
