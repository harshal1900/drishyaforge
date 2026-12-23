// The command-line forms of what REST or MCP already offered. Text only; nothing is made.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';

test('the command line reads layout and text exports, and only a person declares rights', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-gaps-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const engine = createEngine({dir: path.join(dir, 'projects'), deps: {inspect: async () => ({kind: 'image', width: 800, height: 600})}});
  const {id} = engine.createProject({name: 'gaps'});
  writeFileSync(path.join(dir, 'a.png'), 'stand-in');
  const {asset} = await engine.importAsset(id, path.join(dir, 'a.png'));
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 's', duration: 2, layers: [{id: 'l', type: 'title', text: 'Hi'}], narration: [{id: 'n', text: 'Hello there.'}]}}]);

  assert.equal((await run(['layout', id, 'landscape'], engine)).format, 'landscape');
  await assert.rejects(run(['layout', id, 'round'], engine), {code: 'BAD_REQUEST'});
  assert.match(await run(['export', id, 'captions.srt'], engine), /Hello there\./);
  assert.doesNotMatch(await run(['export', id, 'manifest.json'], engine), /sources\//);
  await assert.rejects(run(['export', id, 'secrets.txt'], engine), {code: 'BAD_REQUEST'});
  assert.equal((await run(['rightsCheck', id, asset.id], engine)).result.ok, false);
  await assert.rejects(run(['waveform', id, 'nope'], engine), {code: 'NOT_FOUND'});
  // A test run has no terminal, like an agent's shell.
  writeFileSync(path.join(dir, 'rights.json'), JSON.stringify({status: 'owned'}));
  if (!process.stdin.isTTY) await assert.rejects(run(['rights', id, asset.id, path.join(dir, 'rights.json')], engine), {code: 'HUMAN_REQUIRED'});
});
