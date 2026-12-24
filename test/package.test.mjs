// What `npm pack` would ship. Offline and a dry run: nothing is written or published.
import assert from 'node:assert/strict';
import {execFileSync, execSync} from 'node:child_process';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
// A single command string: npm is a .cmd file on Windows, which only a shell can start. Nothing here is user input.
const packed = JSON.parse(execSync('npm pack --dry-run --json --offline --ignore-scripts', {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}))[0];
const files = packed.files.map((f) => f.path);

test('the package stays private, so it cannot be published by accident', () => {
  assert.equal(pkg.private, true);
});

test('only committed source is packed: no user content, caches, models, media, tests or private files', () => {
  const tracked = new Set(execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding: 'utf8'}).split('\0'));
  assert.deepEqual(files.filter((f) => !tracked.has(f)), []);
  const forbidden = /(^|\/)(node_modules|workspace|episodes|outputs|test|publishing|\.git[\w-]*|\.claude[\w-]*|\.env[^/]*|models)(\/|$)|\.(mp4|mov|wav|mp3|m4a|png|jpe?g|zip|onnx|bin|pem|key)$|\.test\.mjs$|drishyaforge\.local\.json|client_secret|live\.json/i;
  assert.deepEqual(files.filter((f) => forbidden.test(f)), []);
  assert.ok(packed.unpackedSize < 5 * 1024 * 1024, `unexpectedly large: ${packed.unpackedSize} bytes`);
});

test('every export and bin target is in the package', () => {
  for (const target of [...Object.values(pkg.exports), ...Object.values(pkg.bin)]) {
    const file = target.replace(/^\.\//, '');
    if (file.endsWith('*')) assert.ok(files.some((f) => f.startsWith(file.slice(0, -1))), target);
    else assert.ok(files.includes(file), target);
  }
  for (const file of ['LICENSE', 'mcp/package.json', 'mcp/package-lock.json']) assert.ok(files.includes(file), file);
});

test('everything a packed file imports by a relative path is packed too', () => {
  const packedFiles = new Set(files);
  const missing = [];
  for (const file of files.filter((f) => /\.(mjs|tsx?)$/.test(f) && !f.endsWith('.d.mts'))) {
    const code = readFileSync(path.join(root, file), 'utf8');
    for (const [, target] of code.matchAll(/^\s*(?:import\s+|(?:import|export)\b[^'"\n]*?\bfrom\s*)['"](\.{1,2}\/[^'"]+)['"]/gm)) {
      const found = path.posix.join(path.posix.dirname(file), target);
      if (!['', '.ts', '.tsx', '/index.ts'].some((end) => packedFiles.has(found + end))) missing.push(`${file} -> ${target}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('an unpacked copy loads its JavaScript entry points and its bins run', (t) => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'df-pack-')));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const installed = path.join(dir, 'node_modules', 'drishyaforge');
  for (const file of files) {
    mkdirSync(path.dirname(path.join(installed, file)), {recursive: true});
    cpSync(path.join(root, file), path.join(installed, file));
  }
  const env = {...process.env};
  delete env.DRISHYAFORGE_WORKSPACE;
  const run = (args) => execFileSync(process.execPath, args, {cwd: dir, env, encoding: 'utf8'});
  run(['--input-type=module', '-e', "await import('drishyaforge'); await import('drishyaforge/client'); await import('drishyaforge/api');"]);
  const cli = path.join(installed, 'bin', 'drishyaforge.mjs');
  assert.ok(JSON.parse(run([cli, 'capabilities'])).operations.length);
  // Projects made from an installed copy go to the current folder, not inside node_modules.
  const made = JSON.parse(run([cli, 'create', 'Packed']));
  assert.ok(made.id);
  run(['-e', `require('node:fs').statSync(require('node:path').join('drishyaforge-workspace', 'projects'))`]);

  // Node refuses TypeScript under node_modules, so these fail unless the engine strips the types of its own src/.
  writeFileSync(path.join(dir, 'ops.json'), JSON.stringify([{op: 'setCast', cast: [{id: 'a', name: 'A', rig: 'pip'}]},
    {op: 'addScene', scene: {id: 's', duration: 4, layers: [{id: 'c', type: 'character', actorId: 'a'}], narration: [{id: 'n1', text: 'ma moo', speakerId: 'a'}]}}]));
  writeFileSync(path.join(dir, 'words.json'), JSON.stringify({n1: [{text: 'ma', start: 0, end: 0.4}]}));
  run([cli, 'apply', made.id, 'ops.json']);
  assert.equal(JSON.parse(run([cli, 'layout', made.id, 'landscape', '1'])).format, 'landscape');
  assert.ok(JSON.parse(run([cli, 'mouth', made.id, 'words.json'])).ops.length);
  cpSync(path.join(root, 'examples', 'solar-system'), path.join(dir, 'episode'), {recursive: true});
  assert.ok(JSON.parse(run([cli, 'episode', 'episode'])).projectId);
  run(['--input-type=module', '-e', "await import('drishyaforge/register'); await import('drishyaforge/timeline/boxes.ts'); await import('drishyaforge/timeline/brand.ts');"]);
  run(['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(path.join(installed, 'engine', 'render', 'index.mjs')).href)});`]);
});
