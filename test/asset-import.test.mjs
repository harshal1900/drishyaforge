// Import validation and quarantine, through the engine every surface uses. Byte-shaped mocks only; no media.
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createEngine} from '../engine/index.mjs';
import {tenantEngines} from '../mcp/remote-tools.mjs';

const temp = (t) => { const dir = mkdtempSync(path.join(os.tmpdir(), 'df-import-')); t.after(() => rmSync(dir, {recursive: true, force: true})); return dir; };
const put = (dir, name, data) => { const file = path.join(dir, name); writeFileSync(file, data); return file; };

/** A minimal TrueType shape: one OS/2 table holding the embedding flags. */
const font = (flags) => {
  const data = Buffer.alloc(64);
  data.writeUInt32BE(0x00010000, 0); data.writeUInt16BE(1, 4);
  data.write('OS/2', 12, 'latin1'); data.writeUInt32BE(32, 20); data.writeUInt32BE(32, 24);
  data.writeUInt16BE(flags, 40);
  return data;
};
const setup = (t, inspect) => {
  const dir = temp(t);
  const engine = createEngine({dir: path.join(dir, 'projects'), deps: {inspect}});
  return {dir, engine, id: engine.createProject({name: 'p'}).id};
};
const sources = (engine, id) => { const d = path.join(engine.projectDir(id), 'sources'); return existsSync(d) ? readdirSync(d) : []; };

test('a font is checked at import: a restricted one is quarantined, others record their flag', async (t) => {
  const {dir, engine, id} = setup(t, async () => ({kind: 'font'}));
  await assert.rejects(engine.importAsset(id, put(dir, 'no.ttf', font(2))), {code: 'RIGHTS_REFUSED'});
  await assert.rejects(engine.importAsset(id, put(dir, 'bad.ttf', Buffer.alloc(64, 1))), {code: 'BAD_MEDIA'});
  assert.deepEqual(sources(engine, id), []);
  assert.deepEqual((await engine.listQuarantine(id)).map((e) => [e.name, e.code, e.held]), [['no.ttf', 'RIGHTS_REFUSED', true], ['bad.ttf', 'BAD_MEDIA', true]]);
  assert.equal((await engine.importAsset(id, put(dir, 'ok.ttf', font(8)))).asset.embedding, 'editable');
  assert.deepEqual(await engine.purgeQuarantine(id), {removed: 2});
});

test('a sprite atlas must fit an image already in the project', async (t) => {
  const {dir, engine, id} = setup(t, async (file) => (file.endsWith('.png') ? {kind: 'image', width: 64, height: 64} : {kind: 'document'}));
  const atlas = (w) => put(dir, `a${w}.json`, JSON.stringify({schemaVersion: 1, image: 'hero.png', frames: {idle: {x: 0, y: 0, w, h: 32}}}));
  await assert.rejects(engine.importAsset(id, atlas(32)), {code: 'BAD_MEDIA'});
  const {asset} = await engine.importAsset(id, put(dir, 'hero.png', 'png'));
  await assert.rejects(engine.importAsset(id, atlas(128)), {code: 'BAD_MEDIA'});
  assert.equal((await engine.importAsset(id, atlas(32))).asset.atlasImage, asset.id);
  assert.equal((await engine.importAsset(id, put(dir, 'data.json', '{"a":1}'))).asset.atlasImage, undefined);
});

test('remote and hosted engines refuse imports without a scanner, and keep the file aside', async (t) => {
  const dir = temp(t), before = {PATH: process.env.PATH, DRISHYAFORGE_CLAMSCAN: process.env.DRISHYAFORGE_CLAMSCAN};
  t.after(() => { for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  process.env.PATH = dir;
  delete process.env.DRISHYAFORGE_CLAMSCAN;
  const inspect = async () => ({kind: 'video', duration: 1});
  const file = put(dir, 'clip.mp4', 'mock');
  const remote = tenantEngines(path.join(dir, 'tenants'), {deps: {inspect}})('a');
  const {id} = remote.createProject({name: 'p'});
  await assert.rejects(remote.importAsset(id, file), {code: 'FILE_REFUSED'});
  assert.equal((await remote.listQuarantine(id)).length, 1);
  const hosted = createEngine({dir: path.join(dir, 'hosted'), deps: {inspect}});
  const second = hosted.createProject({name: 'p'}).id;
  hosted.requireScanning();
  await assert.rejects(hosted.importAsset(second, file), {code: 'FILE_REFUSED'});
  const cleared = createEngine({dir: path.join(dir, 'cleared'), remote: true, deps: {inspect, scan: async () => ({allowed: true})}});
  assert.equal((await cleared.importAsset(cleared.createProject({name: 'p'}).id, file)).asset.kind, 'video');
});
