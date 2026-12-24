// Packs the engine, installs the tarball into an empty project with a real `npm install`, and uses it from there.
// Run: node test/install-smoke.mjs   (needs the npm registry or a warm cache; CI runs it, `npm test` does not)
// The compositions are compiled, and nothing is rendered: no browser, picture or sound.
import assert from 'node:assert/strict';
import {execFileSync, execSync, spawn} from 'node:child_process';
import {cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
// The real path: on macOS the temporary folder is reached through a link, and on Windows by a short 8.3 name. The space catches unquoted paths.
const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'df install ')));
const project = path.join(dir, 'project');
const env = {...process.env};
for (const key of Object.keys(env)) if (key.startsWith('DRISHYAFORGE_')) delete env[key];

// npm is a .cmd file on Windows, which only a shell starts. The quoted paths are this script's own.
const npm = (command, cwd) => execSync(`npm ${command}`, {cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']});
const node = (args, options = {}) => execFileSync(process.execPath, args, {cwd: project, env, encoding: 'utf8', maxBuffer: 1 << 26, ...options});
const step = (name) => console.log(`- ${name}`);

try {
  step('pack and install');
  const [{filename}] = JSON.parse(npm(`pack --json --pack-destination "${dir}"`, repo));
  mkdirSync(project);
  writeFileSync(path.join(project, 'package.json'), '{"name": "consumer", "private": true, "type": "module"}\n');
  npm(`install --no-audit --no-fund --prefer-offline "${path.join(dir, filename)}"`, project);
  const installed = path.join(project, 'node_modules', 'drishyaforge');
  const manifest = JSON.parse(readFileSync(path.join(installed, 'package.json'), 'utf8'));
  const script = (code) => {
    writeFileSync(path.join(project, 'check.mjs'), code);
    return node(['check.mjs']);
  };

  step('every export imports');
  const names = Object.keys(manifest.exports).flatMap((key) => {
    const name = `drishyaforge${key.slice(1)}`;
    if (!key.endsWith('*')) return [name];
    // The .tsx files are for a bundler; they are compiled below.
    return readdirSync(path.join(installed, 'src', 'timeline')).filter((f) => f.endsWith('.ts')).map((f) => name.replace('*', f));
  });
  script(`await import('drishyaforge/register');
for (const name of ${JSON.stringify(names)}) await (name.endsWith('.json') ? import(name, {with: {type: 'json'}}) : import(name));\n`);

  step('every module loads');
  const inPackage = (folder) => readdirSync(path.join(installed, folder), {recursive: true})
    .filter((file) => file.endsWith('.mjs')).map((file) => `drishyaforge/${folder}/${file.split(path.sep).join('/')}`);
  const modules = [...inPackage('engine'), ...inPackage('api'), ...inPackage('scripts/lib')];
  // Not exports, so they are reached by path. Command-line entry points do nothing when they are only imported.
  script(`import {pathToFileURL} from 'node:url';
for (const name of ${JSON.stringify(modules)}) await import(pathToFileURL(process.cwd() + '/node_modules/' + name).href);\n`);

  step('every bin starts');
  const bin = (name, args, options) => node([path.join(installed, manifest.bin[name]), ...args], options);
  assert.ok(JSON.parse(npm('exec --no -- drishyaforge capabilities', project)).operations.length);
  assert.match(bin('drishyaforge', ['setup', '--dry-run']), /addon\.mjs install tts/);
  assert.doesNotMatch(bin('drishyaforge', ['setup', '--dry-run']), /^npm ci$/m);
  let doctor;
  try { doctor = bin('drishyaforge', ['doctor', '--json']); } catch (error) { doctor = error.stdout; } // exit 1: something is not ready
  const checks = JSON.parse(doctor).checks;
  assert.equal(checks.find((c) => c.name === 'video engine').state, 'ok', 'the doctor does not find the installed Remotion');
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(installed, manifest.bin['drishyaforge-api'])], {cwd: project, env: {...env, DRISHYAFORGE_API_PORT: '0'}});
    let out = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`the API server did not start: ${out}`)); }, 30_000);
    const read = (chunk) => { out += chunk; if (/DrishyaForge API/.test(out)) child.kill(); };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('close', () => { clearTimeout(timer); /DrishyaForge API/.test(out) ? resolve() : reject(new Error(`the API server stopped: ${out}`)); });
  });

  step('layout inspection and mouth cues');
  const cli = (...args) => JSON.parse(bin('drishyaforge', args));
  const {id} = cli('create', 'Installed');
  assert.ok(existsSync(path.join(project, 'drishyaforge-workspace', 'projects', id)), 'work is not kept beside the consuming project');
  assert.ok(!existsSync(path.join(installed, 'workspace')) && !existsSync(path.join(installed, 'drishyaforge-workspace')));
  writeFileSync(path.join(project, 'ops.json'), JSON.stringify([
    {op: 'setCast', cast: [{id: 'a', name: 'A', rig: 'pip'}]},
    {op: 'addScene', scene: {id: 's', duration: 4, layers: [{id: 'c', type: 'character', actorId: 'a'}, {id: 't', type: 'title', text: 'Installed'}],
      narration: [{id: 'n1', text: 'ma moo', speakerId: 'a'}]}},
  ]));
  cli('apply', id, 'ops.json');
  assert.equal(cli('layout', id, 'landscape', '1').format, 'landscape');
  writeFileSync(path.join(project, 'words.json'), JSON.stringify({n1: [{text: 'ma', start: 0, end: 0.4}, {text: 'moo', start: 0.5, end: 0.9}]}));
  assert.ok(cli('mouth', id, 'words.json').ops[0].changes.mouthCues.length);

  step('a legacy episode and the episode scripts');
  cpSync(path.join(repo, 'examples', 'solar-system'), path.join(project, 'episode'), {recursive: true});
  assert.ok(cli('episode', 'episode').projectId);
  node([path.join(installed, 'scripts', 'validate.mjs'), 'episode']);
  // Reaching the usage message shows that the recorder's own imports load.
  assert.throws(() => node([path.join(installed, 'tts', 'narrate.mjs')], {stdio: 'pipe'}), /Give the episode\.json file/);

  step('the MCP server, with its own dependencies');
  assert.throws(() => bin('drishyaforge-mcp', [], {input: '', stdio: 'pipe'}), /setup --addon mcp/);
  env.npm_config_prefer_offline = 'true';
  bin('drishyaforge', ['setup', '--addon', 'mcp']);
  // Reinstalling the package, as an upgrade does, keeps the add-on: it is beside the work, not inside the package.
  npm(`install --no-audit --no-fund --prefer-offline "${path.join(dir, filename)}"`, project);
  rmSync(path.join(installed, 'mcp', 'node_modules'), {recursive: true, force: true});
  assert.ok(existsSync(path.join(project, 'drishyaforge-workspace', 'addons', 'mcp', 'node_modules')));
  const messages = [
    {jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'smoke', version: '1'}}},
    {jsonrpc: '2.0', method: 'notifications/initialized'},
    {jsonrpc: '2.0', id: 2, method: 'tools/call', params: {name: 'layout_get', arguments: {projectId: id, format: 'portrait'}}},
  ];
  const replies = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(installed, manifest.bin['drishyaforge-mcp'])], {cwd: project, env});
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(`the MCP server did not answer: ${err}`)); }, 60_000);
    child.stderr.on('data', (c) => { err += c; });
    child.stdout.on('data', (c) => { out += c; if (/"id":2[,}]/.test(out) && out.endsWith('\n')) child.kill(); });
    child.on('close', () => { clearTimeout(timer); resolve(out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))); });
    child.stdin.write(messages.map((m) => `${JSON.stringify(m)}\n`).join(''));
  });
  const layout = replies.find((r) => r.id === 2)?.result;
  assert.ok(layout && !layout.isError, JSON.stringify(replies).slice(0, 2000));

  step('the compositions compile');
  script(`import {bundleCompositions} from './node_modules/drishyaforge/engine/render/heavy.mjs';
await bundleCompositions({publicDir: ${JSON.stringify(path.join(project, 'episode'))}, outDir: ${JSON.stringify(path.join(dir, 'bundle'))}});\n`);
  assert.ok(existsSync(path.join(dir, 'bundle', 'index.html')));
  console.log('the installed package works');
} finally {
  // Windows lets go of a stopped program's files a moment late.
  rmSync(dir, {recursive: true, force: true, maxRetries: 10, retryDelay: 200});
}
