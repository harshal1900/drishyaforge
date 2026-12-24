// Installs an optional add-on from its committed lockfile into <workspace>/addons/<name> (engine/addons.mjs), where
// npm checks every package against the lockfile's SHA-512. Only a person starts this.
import {spawn} from 'node:child_process';
import {copyFileSync, mkdirSync} from 'node:fs';
import path from 'node:path';
import {addonDir, addonManifest} from './addons.mjs';
import {EngineError} from './schema.mjs';

const npmCi = (cwd) => new Promise((resolve, reject) => {
  // npm is a batch file on Windows, which only a shell can start; every argument here is fixed.
  const child = spawn('npm', ['ci', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund'], {cwd, stdio: 'inherit', shell: process.platform === 'win32'});
  child.on('error', reject);
  child.on('close', (code) => (code === 0 ? resolve() : reject(new EngineError('TOOL_FAILED', `npm ci failed in ${cwd} (${code})`))));
});

export const installAddon = async (name, {env = process.env, run = npmCi} = {}) => {
  const dir = addonDir(name, env);
  mkdirSync(dir, {recursive: true});
  for (const file of ['package.json', 'package-lock.json']) copyFileSync(path.join(addonManifest(name), file), path.join(dir, file));
  await run(dir);
  return dir;
};
