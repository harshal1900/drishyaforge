import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createEngine} from '../engine/index.mjs';

test('a file the scan hook does not clearly allow is not kept', async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'df-scan-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  let answer = () => ({allowed: false, reason: 'flagged'});
  const engine = createEngine({dir: path.join(dir, 'projects'), deps: {inspect: async () => ({kind: 'video', duration: 1}), scan: async (...args) => answer(...args)}});
  const {id} = engine.createProject({name: 'p'});
  const file = path.join(dir, 'clip.mp4');
  writeFileSync(file, 'mock');
  const load = () => engine.importAsset(id, file, {rights: {status: 'owned'}});
  await assert.rejects(load(), {code: 'FILE_REFUSED'});
  answer = () => { throw new Error('scanner down'); };
  await assert.rejects(load(), {code: 'SCAN_FAILED'});
  answer = () => undefined;
  await assert.rejects(load(), {code: 'FILE_REFUSED'});
  const sources = path.join(engine.projectDir(id), 'sources');
  assert.deepEqual(existsSync(sources) ? readdirSync(sources) : [], []);
  answer = () => ({allowed: true});
  assert.equal((await load()).asset.kind, 'video');
});
