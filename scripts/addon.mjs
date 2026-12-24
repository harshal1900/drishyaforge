// Installs one optional add-on from its committed lockfile into <workspace>/addons/<name>/, outside the engine, so that
// upgrading or reinstalling the engine keeps it.
//   node scripts/addon.mjs install <name>     npm ci, then whatever the manifest says to run afterwards
//   node scripts/addon.mjs check <name>       exit status 0 when every package of the manifest is installed
import {execFileSync, execSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {addonDir, addonManifest, addonNames, addonState} from '../engine/addons.mjs';

export const installAddon = (name, {env = process.env, engine, exec = execSync, node = execFileSync} = {}) => {
  const source = addonManifest(name, engine), dir = addonDir(name, env);
  if (!existsSync(path.join(source, 'package.json'))) throw new Error(`there is no add-on "${name}"; there are: ${addonNames(engine).join(', ')}`);
  if (!existsSync(path.join(source, 'package-lock.json'))) throw new Error(`addons/${name} has no package-lock.json, so it cannot be installed reproducibly`);
  const manifest = JSON.parse(readFileSync(path.join(source, 'package.json'), 'utf8'));
  mkdirSync(dir, {recursive: true});
  for (const file of ['package.json', 'package-lock.json']) copyFileSync(path.join(source, file), path.join(dir, file));
  // Run from inside the folder, so no path goes through a shell. ONNX Runtime would otherwise fetch an unused GPU library.
  const options = {cwd: dir, stdio: 'inherit', env: {...env, ONNXRUNTIME_NODE_INSTALL_CUDA: 'skip'}};
  exec(`npm ci --no-audit --no-fund${manifest.drishyaforge?.ignoreScripts ? ' --ignore-scripts' : ''}`, options);
  const after = manifest.drishyaforge?.postInstall;
  if (after) node(process.execPath, after, options);
  return dir;
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [command, name] = process.argv.slice(2);
  try {
    if (command === 'install') {
      console.log(`${name} add-on installed in ${installAddon(name)}`);
      // The detector is its runtime and its models: the same result as `df detector install`.
      if (name === 'subject-detection') {
        const {fetchModels} = await import('../engine/subjects/models.mjs');
        const fetched = await fetchModels();
        console.log(fetched.length ? `downloaded and checked the models: ${fetched.join(', ')}` : 'the models are already in place');
      }
    }
    else if (command === 'check') process.exitCode = addonState(name).ok ? 0 : 1;
    else throw new Error('usage: node scripts/addon.mjs install|check <name>');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
