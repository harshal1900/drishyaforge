// Node refuses to load TypeScript from under node_modules. An installed copy strips the types with a hook that does not
// exist yet while static imports load, so TypeScript is imported through engine/ts.mjs. Only the source is read.
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {commandFolder, planSetup} from '../scripts/lib/setup-plan.mjs';
import {voiceModelDir} from '../scripts/lib/workspace.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const imports = (file) => [...readFileSync(file, 'utf8').matchAll(/^(?:import|export)\b[^;]*?from\s*'(\.[^']*)'|^import\s*'(\.[^']*)'/gm)]
  .map((m) => path.resolve(path.dirname(file), m[1] ?? m[2]));
const typescriptBehind = (file, seen = new Set()) => {
  if (/\.tsx?$/.test(file)) return [path.relative(root, file)];
  if (seen.has(file)) return [];
  seen.add(file);
  return imports(file).flatMap((next) => typescriptBehind(next, seen));
};

test('no module imports TypeScript statically, directly or through another', () => {
  const modules = ['api', 'bin', 'capture', 'engine', 'mcp', 'scripts', 'tts'].flatMap((dir) => readdirSync(path.join(root, dir), {recursive: true})
    .filter((f) => f.endsWith('.mjs') && !/node_modules|\.test\.mjs$/.test(f)).map((f) => path.join(root, dir, f)));
  for (const file of modules) assert.deepEqual(typescriptBehind(file), [], path.relative(root, file));
});

test('an installed package sets up its add-ons without reinstalling itself', () => {
  const commands = planSetup(['--mcp'], {installed: true, remotionCli: '/x y/remotion-cli.js'});
  assert.deepEqual(commands, ['node scripts/addon.mjs install tts', 'node scripts/addon.mjs install mcp', 'node "/x y/remotion-cli.js" browser ensure']);
});

test('an installed package keeps the browser and the voice model outside itself', () => {
  const places = {installed: true, root: '/p/node_modules/drishyaforge', project: '/p'};
  assert.equal(commandFolder('node "/x/remotion-cli.js" browser ensure', places), '/p');
  assert.equal(commandFolder('node scripts/addon.mjs install tts', places), places.root);
  assert.equal(commandFolder('npx remotion browser ensure', {...places, installed: false}), places.root);
  const env = {DRISHYAFORGE_WORKSPACE: path.resolve(root, '..', 'df-work')};
  assert.equal(voiceModelDir(env, {isInstalled: true}), path.join(env.DRISHYAFORGE_WORKSPACE, 'models'));
  assert.equal(voiceModelDir({}, {isInstalled: false, engine: root}), path.join(root, 'tts', 'models'));
  assert.equal(voiceModelDir({DRISHYAFORGE_MODELS: 'kept'}), path.resolve('kept'));
});
