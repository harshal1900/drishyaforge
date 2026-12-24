import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {addonDir, addonNames, addonState, importAddon, resolveAddon} from '../engine/addons.mjs';
import {installAddon} from '../scripts/addon.mjs';
import {readiness} from '../scripts/lib/readiness.mjs';
import {planSetup} from '../scripts/lib/setup-plan.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const temp = (t) => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'df addons ')));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
};
/** Writes a package as npm would leave it in `folder`/node_modules. */
const put = (folder, name, version, files = {'index.js': ''}, more = {}) => {
  const dir = path.join(folder, 'node_modules', name);
  mkdirSync(dir, {recursive: true});
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({name, version, main: 'index.js', ...more}));
  for (const [file, text] of Object.entries(files)) writeFileSync(path.join(dir, file), text);
};
/** An engine folder holding one add-on manifest. */
const engineWith = (t, name, manifest, lock = true) => {
  const engine = temp(t), dir = path.join(engine, 'addons', name);
  mkdirSync(dir, {recursive: true});
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest));
  if (lock) writeFileSync(path.join(dir, 'package-lock.json'), '{}');
  return engine;
};

test('add-ons resolve from their own folder and names cannot leave it', (t) => {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'df-addons-')));
  t.after(() => rmSync(base, {recursive: true, force: true}));
  const env = {DRISHYAFORGE_ADDONS: base};
  assert.equal(addonDir('subject', env), path.join(base, 'subject'));
  assert.equal(resolveAddon('subject', 'demo', env), null);
  const pkg = path.join(base, 'subject', 'node_modules', 'demo');
  mkdirSync(pkg, {recursive: true});
  writeFileSync(path.join(base, 'subject', 'package.json'), '{}');
  writeFileSync(path.join(pkg, 'package.json'), '{"name":"demo","main":"index.js"}');
  writeFileSync(path.join(pkg, 'index.js'), '');
  assert.equal(resolveAddon('subject', 'demo', env), path.join(pkg, 'index.js'));
  for (const name of ['..', 'a/b', '', 'A']) assert.throws(() => addonDir(name, env));
});

test('importAddon loads from the add-on folder with the conditions of an ordinary import', async (t) => {
  const base = temp(t), dir = path.join(base, 'demo');
  put(dir, 'df-demo', '1.0.0', {'index.js': 'module.exports = {kind: "require"};', 'esm.mjs': 'export const kind = "import";'}, {exports: {'.': {import: './esm.mjs', require: './index.js'}}});
  writeFileSync(path.join(dir, 'package.json'), '{}');
  assert.equal((await importAddon('demo', 'df-demo', {DRISHYAFORGE_ADDONS: base})).kind, 'import');
  await assert.rejects(importAddon('demo', 'df-absent', {DRISHYAFORGE_ADDONS: base}), {code: 'ERR_MODULE_NOT_FOUND'});
});

test('installing copies the committed manifest and lockfile and runs npm ci there', (t) => {
  const engine = engineWith(t, 'demo', {dependencies: {x: '1.0.0'}, drishyaforge: {ignoreScripts: true, postInstall: ['node_modules/x/cli.js', 'go']}});
  const env = {DRISHYAFORGE_ADDONS: temp(t)}, ran = [];
  const dir = installAddon('demo', {env, engine, exec: (command, options) => ran.push([command, options.cwd, options.env.ONNXRUNTIME_NODE_INSTALL_CUDA]), node: (program, args, options) => ran.push([args, options.cwd])});
  assert.equal(dir, addonDir('demo', env));
  assert.deepEqual(ran, [['npm ci --no-audit --no-fund --ignore-scripts', dir, 'skip'], [['node_modules/x/cli.js', 'go'], dir]]);
  assert.ok(existsSync(path.join(dir, 'package-lock.json')));
  assert.throws(() => installAddon('nope', {env, engine, exec: assert.fail}), /there is no add-on "nope"; there are: demo/);
  assert.throws(() => installAddon('demo', {env, engine: engineWith(t, 'demo', {}, false), exec: assert.fail}), /no package-lock/);
});

test('an upgraded engine sees that an add-on is behind, and an older install beside the code is still used', async (t) => {
  const engine = engineWith(t, 'mcp', {dependencies: {'@modelcontextprotocol/sdk': '2.0.0'}});
  const env = {DRISHYAFORGE_ADDONS: temp(t)};
  assert.deepEqual(addonState('mcp', env, engine), {ok: false, installed: false, differs: ['@modelcontextprotocol/sdk missing, expected 2.0.0']});
  put(path.join(engine, 'mcp'), '@modelcontextprotocol/sdk', '2.0.0');
  assert.equal(addonState('mcp', env, engine).ok, true);
  put(addonDir('mcp', env), '@modelcontextprotocol/sdk', '1.0.0');
  assert.deepEqual(addonState('mcp', env, engine).differs, ['@modelcontextprotocol/sdk 1.0.0, expected 2.0.0']);
  const extra = path.join(engine, 'addons', 'pdf');
  mkdirSync(extra, {recursive: true});
  writeFileSync(path.join(extra, 'package.json'), '{"dependencies": {"y": "1.0.0"}}');
  const checks = (await readiness({repo: engine, env: {...env, DRISHYAFORGE_WORKSPACE: temp(t)}, freeBytes: 9e9})).checks;
  assert.match(checks.find((c) => c.name === 'MCP server').detail, /out of date/);
  const pdf = checks.find((c) => c.name === 'pdf add-on');
  assert.deepEqual([pdf.state, pdf.remedy], ['optional', 'npm run setup -- --addon pdf']);
});

test('any add-on with a manifest can be asked for by name', () => {
  const addons = ['capture', 'mcp', 'pdf', 'tts'];
  assert.deepEqual(planSetup(['--addon', 'pdf'], {addons}), ['node scripts/addon.mjs install pdf']);
  assert.deepEqual(planSetup(['--addon=pdf', '--addon', 'tts', '--dry-run'], {addons}), ['node scripts/addon.mjs install pdf', 'node scripts/addon.mjs install tts']);
  assert.deepEqual(planSetup(['--pdf', '--no-voice'], {addons}), ['npm ci', 'node scripts/addon.mjs install pdf', 'npx remotion browser ensure']);
  assert.deepEqual(planSetup(['--light', '--addon', 'pdf'], {addons}), ['npm ci', 'node scripts/addon.mjs install pdf']);
  assert.throws(() => planSetup(['--addon', 'gone'], {addons}), /there is no add-on/);
  assert.throws(() => planSetup(['--gone'], {addons}), /unknown option/);
});

test('every manifest is locked, and the copies kept for `npm ci --prefix` are the same files', () => {
  for (const name of ['capture', 'mcp', 'tts']) {
    assert.ok(addonNames().includes(name));
    for (const file of ['package.json', 'package-lock.json']) {
      const read = (dir) => readFileSync(path.join(root, dir, file), 'utf8').replace(/\r\n/g, '\n');
      assert.equal(read(`addons/${name}`), read(name), `${name}/${file} and addons/${name}/${file} differ`);
    }
  }
  for (const name of addonNames()) assert.ok(existsSync(path.join(root, 'addons', name, 'package-lock.json')), name);
});
