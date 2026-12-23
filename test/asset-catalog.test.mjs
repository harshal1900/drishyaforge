// Imports fill the catalogue, which is searched, reused, expired and deleted through the engine and its surfaces.
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';
import {importResult} from '../engine/providers/index.mjs';

const setup = (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'df-catalog-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const catalogDir = path.join(dir, 'catalog');
  const engine = createEngine({dir: path.join(dir, 'projects'), catalogDir, deps: {inspect: async () => ({kind: 'audio', duration: 1, hasAudio: true})}});
  const put = (name, data) => { const file = path.join(dir, name); writeFileSync(file, data); return file; };
  return {engine, catalogDir, put, id: engine.createProject({name: 'p'}).id, other: engine.createProject({name: 'q'}).id};
};
const owned = {status: 'owned', license: 'OWNED', evidence: {note: 'mine', checkedAt: '2026-01-01'}};
const kept = (catalogDir) => (existsSync(path.join(catalogDir, 'files')) ? readdirSync(path.join(catalogDir, 'files')) : []);

test('an import is catalogued once, found, used in another project with its rights, and deleted with its file', async (t) => {
  const {engine, catalogDir, put, id, other} = setup(t);
  const {asset} = await engine.importAsset(id, put('rain.wav', 'rain'), {rights: {status: 'unverified'}});
  // The same bytes elsewhere merge: rights recorded later fill the gap.
  await engine.importAsset(other, put('rain-copy.wav', 'rain'), {rights: owned});
  const found = await engine.searchCatalog('rain');
  assert.deepEqual([found.length, found[0].rights.status, kept(catalogDir).length], [1, 'owned', 1]);
  const third = engine.createProject({name: 'r'}).id;
  const used = await run(['catalogAdd', third, asset.sha256], engine);
  assert.deepEqual([used.asset.sha256, used.asset.origin, used.asset.name, used.asset.rights.license], [asset.sha256, 'catalog', 'rain.wav', 'OWNED']);
  await engine.removeCatalogItem(asset.sha256);
  assert.deepEqual([kept(catalogDir), await engine.searchCatalog('rain')], [[], []]);
});

test('media add fills the catalogue, and an expired licence is neither found nor cleared', async (t) => {
  const {engine, catalogDir, put, id} = setup(t);
  const rights = {status: 'licensed', license: 'CC-BY-4.0', creator: 'A', title: 'Old tune', sourcePage: 'https://example.org/p', evidence: {url: 'https://example.org/l', checkedAt: '2020-01-01'}, expiresAt: '2021-01-01'};
  await importResult(engine, id, {file: put('tune.wav', 'tune'), rights, origin: 'stock'});
  assert.deepEqual(await engine.searchCatalog('tune'), []);
  const report = await engine.deliverableReport(id);
  assert.equal(report.items.length, 0);
  const assetId = engine.getProject(id).doc.assets[0].id;
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 's', duration: 2, layers: []}}, {op: 'addAudio', track: 'music', item: {id: 'm', assetId}}]);
  assert.match((await engine.deliverableReport(id)).blocked[0].reasons.join(), /expired/);
  assert.deepEqual(await engine.purgeCatalog(), {removed: 1});
  assert.deepEqual(kept(catalogDir), []);
});

test('a later import that declares a personal voice carries the need for consent into reuse', async (t) => {
  const {engine, put, id} = setup(t);
  const file = put('me.wav', 'my voice');
  await engine.importAsset(id, file, {rights: {status: 'owned'}});
  const second = engine.createProject({name: 'q'}).id;
  await engine.importAsset(second, file, {rights: {status: 'owned', voiceType: 'user'}});
  const third = engine.createProject({name: 'r'}).id;
  const {asset} = await engine.addFromCatalog(third, engine.getProject(id).doc.assets[0].sha256);
  assert.equal(asset.rights.voiceType, 'user');
});
