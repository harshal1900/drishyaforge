// Installs an optional add-on from its committed lockfile (addons/<name>/) into the workspace (engine/addons.mjs), where
// an upgrade of the engine keeps it. `node scripts/addon.mjs <name>`, or `npm run setup -- --<name>`.
import {execSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {addonDir, addonManifest} from '../engine/addons.mjs';

/** `run(command, cwd)` stands in for npm in tests. Returns the folder installed into. */
export const installAddon = (name, {env = process.env, run = (command, cwd) => execSync(command, {cwd, stdio: 'inherit'})} = {}) => {
  const from = addonManifest(name);
  if (!existsSync(path.join(from, 'package-lock.json'))) throw new Error(`there is no add-on called ${name}`);
  const to = addonDir(name, env);
  mkdirSync(to, {recursive: true});
  for (const file of ['package.json', 'package-lock.json']) copyFileSync(path.join(from, file), path.join(to, file));
  // Run inside the folder, so no path has to be quoted for a shell.
  run('npm ci --no-audit --no-fund', to);
  return to;
};

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  console.log('installed into', installAddon(process.argv[2] ?? ''));
}
