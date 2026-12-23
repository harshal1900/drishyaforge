// The files other projects copy: the example operations, the skill package and the client settings.
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';
import {OPERATIONS} from '../engine/ops.mjs';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const text = (p) => readFileSync(at(p), 'utf8');

test('the quick start works through the command line without media or keys', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-quickstart-'));
  try {
    const engine = createEngine({dir});
    const file = (name) => at(`integrations/quickstart/${name}`);
    const {id} = await run(['create', 'Quickstart', file('brief.json')], engine);
    assert.equal((await run(['propose', id, file('ops/01-create-scenes.json')], engine)).baseRevision, 1);
    await run(['apply', id, file('ops/01-create-scenes.json'), '1'], engine);
    const revised = await run(['apply', id, file('ops/02-revise-hook.json'), '2'], engine);
    assert.deepEqual(revised.doc.timeline.scenes.map((s) => s.duration), [3, 10, 5]);
    assert.deepEqual(revised.doc.assets, []);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('the skill is self-contained and names every client operation', () => {
  const skill = text('skills/drishyaforge/SKILL.md');
  assert.match(skill, /^---\nname: drishyaforge\ndescription: .+\n---\n/);
  const files = ['SKILL.md', ...readdirSync(at('skills/drishyaforge/references')).map((f) => `references/${f}`)];
  for (const file of files) {
    const from = path.dirname(at(`skills/drishyaforge/${file}`));
    for (const [, link] of text(`skills/drishyaforge/${file}`).matchAll(/\]\(([^)#]+)\)/g)) {
      const target = path.resolve(from, link);
      assert.ok(target.startsWith(at('skills/drishyaforge')) && existsSync(target), `${file}: ${link}`);
    }
  }
  const contract = text('skills/drishyaforge/references/data-contract.md');
  for (const op of Object.keys(OPERATIONS).filter((o) => o !== 'addAsset')) assert.match(contract, new RegExp(`\\b${op}\\b`));
});

test('client settings parse and point at the server', () => {
  for (const file of ['claude-code.mcp.json', 'claude-desktop.json', 'gemini-settings.json']) {
    const {drishyaforge} = JSON.parse(text(`integrations/mcp/${file}`)).mcpServers;
    assert.match(drishyaforge.args[0], /mcp\/server\.mjs$/);
  }
  assert.match(text('integrations/mcp/codex-config.toml'), /\[mcp_servers\.drishyaforge\]/);
  assert.equal(text('integrations/quickstart/CLAUDE.md').trim(), '@AGENTS.md');
});
