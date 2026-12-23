// The capability registry must match what the CLI, REST and MCP really offer. Source and route tables only: no
// server starts and no dependency beyond the engine is needed.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {ROUTES} from '../api/api.mjs';
import {CAPABILITIES, REGISTRY_VERSION} from '../api/parity.mjs';
import {LOCAL_ONLY, REMOTE_TOOLS} from '../mcp/remote-tools.mjs';

const source = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const between = (text, start) => text.slice(text.indexOf(start) + start.length).split('\n  };')[0];
const keys = (text) => [...text.matchAll(/^ {4}(\w+): /gm)].map((m) => m[1]);
const toolNames = (file) => [...source(file).matchAll(/^ {2}tool\('(\w+)'/gm)].map((m) => m[1]);
const sorted = (values) => [...new Set(values)].sort();

const real = {
  cli: [...keys(between(source('engine/cli.mjs'), 'const commands = {')), ...keys(between(source('engine/providers/cli.mjs'), 'const commands = {'))],
  rest: ROUTES.map((r) => `${r.method} ${r.pattern.source.slice('^\\/api\\/v1\\/'.length, -1).replaceAll('\\/', '/')
    .replace('(\\d+)', ':n').replaceAll('([^/]+)', ':id').replace(/\(captions.*\)$/, ':file')}`),
  mcp: [...toolNames('mcp/tools.mjs'), ...toolNames('mcp/file-tools.mjs')],
};

test('every command, route and tool is recorded once, and nothing recorded is missing', () => {
  assert.equal(REGISTRY_VERSION, 1);
  assert.equal(new Set(CAPABILITIES.map((c) => c.id)).size, CAPABILITIES.length);
  for (const surface of ['cli', 'rest', 'mcp']) {
    const recorded = CAPABILITIES.flatMap((c) => c[surface]);
    assert.equal(recorded.length, new Set(recorded).size, `${surface}: listed twice`);
    assert.ok(real[surface].length > 20, surface);
    assert.deepEqual(sorted(recorded), sorted(real[surface]), surface);
  }
});

test('a missing surface has a reason', () => {
  for (const capability of CAPABILITIES) {
    for (const surface of ['cli', 'rest', 'mcp']) assert.equal(!capability[surface].length, !!capability.why[surface], `${capability.id}: ${surface}`);
  }
});

test('every local tool is either allowed remotely or kept local for a reason', () => {
  const local = toolNames('mcp/tools.mjs');
  assert.deepEqual(sorted([...REMOTE_TOOLS, ...Object.keys(LOCAL_ONLY)]), sorted(local));
  assert.equal(REMOTE_TOOLS.length + Object.keys(LOCAL_ONLY).length, local.length);
});
