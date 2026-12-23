// Derived media with a stand-in for FFmpeg: it only writes a few bytes to the output path.
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createEngine} from '../engine/index.mjs';

test('derived media is a new asset with the source rights, a proxy is not, and originals stay', async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'df-derive-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const calls = [];
  const engine = createEngine({dir: path.join(dir, 'projects'), deps: {
    inspect: async (file) => ({kind: file.endsWith('.wav') ? 'audio' : 'video', duration: 2, hasAudio: true, ...(file.endsWith('.wav') ? {} : {width: 1920, height: 1080})}),
    ffmpeg: async (args) => { calls.push(args); writeFileSync(args.at(-1), `made ${calls.length}`); },
  }});
  const {id} = engine.createProject({name: 'p'});
  const file = path.join(dir, 'clip.mp4');
  writeFileSync(file, 'original');
  const {asset} = await engine.importAsset(id, file, {rights: {status: 'owned'}});

  const cleaned = await engine.deriveAsset(id, asset.id, {type: 'cleanup', options: {loudness: true}});
  assert.equal(cleaned.asset.kind, 'audio');
  assert.equal(cleaned.asset.rights.status, 'owned');
  assert.equal(cleaned.asset.rights.derivedFrom, asset.id);
  const proxy = await engine.deriveAsset(id, asset.id, {type: 'proxy'});
  assert.ok(proxy.bytes > 0 && !proxy.asset);
  assert.ok(existsSync(path.join(engine.projectDir(id), 'proxies', `${asset.id}.mp4`)));
  assert.equal(engine.getProject(id).doc.assets.length, 2);

  // The bundled FFmpeg has no noise reduction, so nothing runs.
  await assert.rejects(engine.deriveAsset(id, asset.id, {type: 'cleanup', options: {noiseReduction: 'light'}}), {code: 'UNSUPPORTED'});
  await assert.rejects(engine.deriveAsset(id, asset.id, {type: 'normalize'}, {maxBytes: 1}), {code: 'QUOTA_EXCEEDED'});
  await assert.rejects(engine.deriveAsset(id, cleaned.asset.id, {type: 'proxy'}), {code: 'BAD_REQUEST'});
  assert.equal(calls.length, 3);
});
