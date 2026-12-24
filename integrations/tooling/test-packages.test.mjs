import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {root, validate} from './validate-packages.mjs';

const read = (p) => readFileSync(path.join(root, p), 'utf8');
const readJSON = (p) => JSON.parse(read(p));

test('all plugin packages and cloud config validate', () => {
  const result = validate(root);
  assert.deepEqual(result.errors, []);
  assert.equal(result.ok, true);
});

test('version registry declares six packages with truthful local-only status', () => {
  const data = readJSON('integrations/plugins/versions.json');
  assert.equal(data.version, '0.1.0-alpha.1');
  assert.equal(data.publicBaseline, 'ab0a569');
  assert.deepEqual(data.packages.map((p) => p.id).sort(),
    ['chatgpt', 'claude-code', 'codex', 'gemini', 'mcp-client', 'shared']);
  for (const pkg of data.packages) {
    assert.equal(pkg.version, data.version);
    assert.doesNotMatch(JSON.stringify(pkg.status ?? pkg), /publicly available|verified live|production/i);
  }
});

test('launcher copies match template and only forward stdio to the existing MCP server', () => {
  const template = read('integrations/tooling/templates/launcher.mjs');
  assert.match(template, /mcp\/server\.mjs/);
  assert.doesNotMatch(template, /http:\/\/|https:\/\//);
  for (const pkg of ['chatgpt', 'codex', 'gemini/drishyaforge', 'mcp-client']) {
    assert.equal(read(`integrations/plugins/${pkg}/launcher.mjs`), template);
  }
});

test('manual acceptance workflow cannot trigger automatically and does not render by default', () => {
  const text = read('.github/workflows/acceptance.yml');
  assert.match(text, /workflow_dispatch:/);
  assert.doesNotMatch(text, /\b(push|pull_request):/);
  assert.match(text, /run_media:[\s\S]*?default: false/);
  assert.match(text, /actions\/upload-artifact@v4/);
  assert.match(text, /actions\/cache@v4/);
});

test('devcontainer and notebooks are lightweight development scaffolding', () => {
  const devcontainer = readJSON('.devcontainer/devcontainer.json');
  assert.match(devcontainer.postCreateCommand, /df-cloud-setup\.sh --install && node scripts\/doctor\.mjs/);
  assert.equal(existsSync(path.join(root, 'integrations/cloud/Dockerfile')), true);
  for (const name of ['colab', 'kaggle']) {
    const notebook = readJSON(`integrations/cloud/${name}/drishyaforge_acceptance.ipynb`);
    assert.ok(notebook.cells.length > 0);
    const source = notebook.cells.filter((c) => c.cell_type === 'code').map((c) => c.source.join('')).join('\n');
    assert.doesNotMatch(source, /npm run setup/);
    assert.match(source, /df-cloud-setup\.sh/);
  }
});

test('deterministic packaging produces stable checksums', () => {
  const script = path.join(root, 'integrations/tooling/package-plugins.mjs');
  const first = spawnSync(process.execPath, [script], {cwd: root, encoding: 'utf8'});
  assert.equal(first.status, 0, first.stderr);
  const before = read('integrations/dist/checksums.sha256');
  const second = spawnSync(process.execPath, [script], {cwd: root, encoding: 'utf8'});
  assert.equal(second.status, 0, second.stderr);
  assert.equal(read('integrations/dist/checksums.sha256'), before);
  const manifest = readJSON('integrations/dist/release-manifest.json');
  assert.equal(manifest.artifacts.length, 7);
  assert.equal(manifest.deterministic, true);
});
