// Cloud and Codespaces setup, checked as files. Nothing is installed, built, triggered or rendered.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {FORMATS} from '../engine/schema.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const list = (dir) => readdirSync(path.join(root, dir)).map((name) => `${dir}/${name}`);

const NOTEBOOKS = ['colab', 'kaggle'].map((n) => `integrations/cloud/${n}/drishyaforge_acceptance.ipynb`);
const SCRIPTS = list('integrations/cloud/scripts').filter((f) => f.endsWith('.sh'));
const WORKFLOWS = list('.github/workflows');
const HEAVY = /npm run (setup|video|thumbnails|stills|capture)|acceptance-fixture|remotion (render|browser)|playwright install/;

/** The text of one top-level YAML block. */
const block = (text, key) => text.split(new RegExp(`^${key}:`, 'm'))[1]?.split(/^(?=[\w-]+:)/m)[0] ?? '';
const triggers = (text) => [...block(text, 'on').matchAll(/^ {2}([\w-]+):/gm)].map((m) => m[1]);
const steps = (text) => text.split(/^ {6}- /m).slice(1);

test('the acceptance workflow is where GitHub finds it and only a person can start it', () => {
  const text = read('.github/workflows/acceptance.yml');
  assert.deepEqual(triggers(text), ['workflow_dispatch']);
  assert.match(block(text, 'permissions'), /contents: read/);
  assert.match(text, /timeout-minutes: \d+/);
  assert.match(text, /git rev-parse HEAD/);
  assert.match(text, /retention-days:/);
});

test('its inputs offer real scenarios and formats, and everything heavy is off by default', () => {
  const inputs = block(read('.github/workflows/acceptance.yml'), 'on');
  const input = (name) => inputs.split(new RegExp(`^ {6}${name}:\\n`, 'm'))[1].split(/^ {6}(?=\w+:)/m)[0];
  const options = (name) => [...input(name).matchAll(/^ {10}- (\S+)/gm)].map((m) => m[1]);
  assert.deepEqual(options('format'), FORMATS);
  for (const scenario of options('scenario').filter((s) => !['checks', 'fixture'].includes(s))) assert.ok(list(`examples/${scenario}`).some((f) => f.endsWith('episode.json')), scenario);
  assert.match(input('scenario'), /default: checks/);
  for (const flag of ['run_media', 'include_voice']) assert.match(input(flag), /default: false/, flag);
});

test('no step renders or installs the renderer unless it was opted in, and pushes never do', () => {
  for (const step of steps(read('.github/workflows/acceptance.yml')).filter((s) => HEAVY.test(s))) {
    assert.match(step, /if: inputs\.run_media && /);
  }
  for (const file of WORKFLOWS) {
    const text = read(file);
    if (triggers(text).some((t) => t !== 'workflow_dispatch')) assert.doesNotMatch(text, HEAVY, file);
    assert.doesNotMatch(text, /gh workflow run|workflow_run|repository_dispatch|schedule:/, file);
  }
});

test('devcontainer and notebooks are valid JSON with the parts they need', () => {
  const devcontainer = JSON.parse(read('.devcontainer/devcontainer.json'));
  // Ready when opened: the locked dependencies, then the doctor.
  assert.match(devcontainer.postCreateCommand, /df-cloud-setup\.sh --install && node scripts\/doctor\.mjs$/);
  assert.equal(devcontainer.remoteUser, 'dev');
  // The dockerfile is found from devcontainer.json's folder, not from the build context.
  const docker = read(path.posix.join('.devcontainer', devcontainer.build.dockerfile));
  assert.match(docker, /^FROM node:\d+\.\d+\.\d+-bookworm-slim@sha256:[0-9a-f]{64} AS base$/m);
  assert.match(docker, new RegExp(`^FROM base AS engine$`, 'm'));
  assert.equal(devcontainer.build.target, 'base');
  assert.match(docker, /^USER (?!root)\w+/m);
  assert.equal(docker.match(/^USER /gm).length, 1);
  // Lockfile installs only, and no renderer unless asked for.
  assert.doesNotMatch(docker, /npm (install|i |run setup)/);
  assert.match(docker, /^ARG WITH_BROWSER=0$/m);
  assert.ok(Number(read('.nvmrc')) >= 22);
  const ignored = read('.dockerignore').split('\n');
  for (const name of ['**/node_modules', 'workspace', '**/.env*', 'drishyaforge.local.json', '.git']) assert.ok(ignored.includes(name), name);
  for (const file of NOTEBOOKS) {
    const notebook = JSON.parse(read(file));
    assert.equal(notebook.nbformat, 4, file);
    const code = notebook.cells.filter((c) => c.cell_type === 'code');
    assert.ok(code.every((c) => c.execution_count === null && c.outputs.length === 0), `${file}: saved outputs`);
  }
});

test('running every notebook cell installs no renderer and renders nothing', () => {
  for (const file of NOTEBOOKS) {
    const cells = JSON.parse(read(file)).cells.filter((c) => c.cell_type === 'code').map((c) => c.source.join(''));
    const source = cells.join('\n');
    // Every switch is off, and each command that costs or renders sits under one.
    const switches = [...source.matchAll(/^((?:RUN|INSTALL)_\w+) = (\w+)/gm)];
    assert.ok(switches.length >= 5, file);
    for (const [, name, value] of switches) assert.equal(value, 'False', `${file}: ${name}`);
    for (const cell of cells.filter((c) => /'setup'|'render'|'apply'|'n@|'--run'|video\.mjs/.test(c))) assert.match(cell, /^if .*(RUN|INSTALL)_\w+/m, file);
    assert.match(source, /\(22, 18\)/, `${file}: Node version check`);
    assert.doesNotMatch(source, /'approve'/, `${file}: a notebook must not approve`);
    assert.doesNotMatch(source, /^\s*[!%]/m, `${file}: shell magic`);
  }
});

test('the shell scripts are strict, LF-only and fetch nothing to run', () => {
  assert.ok(SCRIPTS.length >= 2);
  for (const file of SCRIPTS) {
    const raw = readFileSync(path.join(root, file), 'utf8');
    assert.match(raw, /^#!\/usr\/bin\/env (sh|bash)\n/, file);
    assert.doesNotMatch(raw, /\r/, file);
    assert.match(raw, /^set -eu$/m, file);
    assert.doesNotMatch(raw, /\beval\b|(curl|wget)\b.*\|\s*(ba)?sh|\[\[|^\s*function /m, file);
  }
});

test('the shell scripts parse', {skip: process.platform === 'win32' && 'no sh on Windows'}, () => {
  for (const file of SCRIPTS) assert.equal(spawnSync('sh', ['-n', path.join(root, file)]).status, 0, file);
});

test('no cloud file holds or asks for a secret', () => {
  const files = [...WORKFLOWS, ...SCRIPTS, ...NOTEBOOKS, '.devcontainer/devcontainer.json', 'integrations/cloud/Dockerfile'];
  for (const file of files) {
    assert.doesNotMatch(read(file), /\$\{\{\s*secrets\.|(sk|ghp|gho|hf)[-_][A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY|(API_KEY|TOKEN|SECRET|PASSWORD)\s*[=:]\s*['"]?[A-Za-z0-9_-]{8,}/, file);
  }
});

const python = ['python3', 'python'].find((name) => spawnSync(name, ['-c', 'import ast']).status === 0);

test('every notebook cell is valid Python', {skip: !python && 'no Python here'}, () => {
  // Parsed, never run.
  const check = 'import ast, json, sys\nfor c in json.load(open(sys.argv[1], encoding="utf-8"))["cells"]:\n    if c["cell_type"] == "code": ast.parse("".join(c["source"]))';
  for (const file of NOTEBOOKS) {
    const result = spawnSync(python, ['-I', '-c', check, path.join(root, file)], {encoding: 'utf8'});
    assert.equal(result.status, 0, `${file}: ${result.stderr}`);
  }
});

test('notebooks install from the repository, run the doctor, and name only files and commands that exist', () => {
  const cli = read('engine/cli.mjs');
  for (const file of NOTEBOOKS) {
    const source = JSON.parse(read(file)).cells.filter((c) => c.cell_type === 'code').map((c) => c.source.join('')).join('\n');
    const order = ['git', 'df-cloud-setup.sh', 'scripts/doctor.mjs', 'RUN_SCENARIOS = False', 'RUN_BENCHMARK = False'].map((s) => source.indexOf(s));
    assert.ok(order.every((at, i) => at >= 0 && (!i || at > order[i - 1])), `${file}: ${order}`);
    for (const [, name] of source.matchAll(/'((?:scripts|integrations|engine|examples)\/[\w./-]+\.(?:mjs|sh))'/g)) assert.ok(readFileSync(path.join(root, name)), `${file}: ${name}`);
    for (const [, command] of source.matchAll(/\bdf\('(\w+)'/g)) assert.match(cli, new RegExp(`\\b${command}\\b`), `${file}: ${command}`);
    for (const scenario of ['solar-system', 'slow-seed']) assert.ok(list(`examples/${scenario}`).some((f) => f.endsWith('episode.json')));
  }
});
