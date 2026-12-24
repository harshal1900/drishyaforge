// Storage counted once, failed renders leaving nothing, and rights that never loosen on a second import. Mocks only.
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {openCatalog} from '../engine/assets/catalog.mjs';
import {checkRights, restrictRights, rightsDetail, tightenRights} from '../engine/assets/rights.mjs';
import {createEngine} from '../engine/index.mjs';
import {importResult} from '../engine/providers/index.mjs';
import {runJob} from '../engine/worker.mjs';

const temps = [];
const temp = () => { const d = mkdtempSync(path.join(tmpdir(), 'df-once-')); temps.push(d); return d; };
after(() => temps.forEach((d) => rmSync(d, {recursive: true, force: true})));
const inspect = async () => ({kind: 'image', width: 2, height: 2});
const write = (file, bytes, fill = 1) => { mkdirSync(path.dirname(file), {recursive: true}); writeFileSync(file, Buffer.alloc(bytes, fill)); return file; };

test('a file waiting inside the folders is counted once, a repeat adds nothing, and a refused staged file goes', async () => {
  const engine = createEngine({dir: temp(), limits: {tenantBytes: 30_000}, deps: {inspect}});
  const {id} = engine.createProject({name: 'p'});
  const staged = () => write(path.join(path.dirname(engine.projectDir(id)), '.providers', 'staging', 'a.png'), 16_000);
  const made = {file: staged(), rights: {status: 'unverified'}, origin: 'stock'};
  await importResult(engine, id, made);
  // The quota has no room for a second copy of these bytes, and none is needed.
  assert.equal((await engine.importAsset(id, write(path.join(temp(), 'a.png'), 16_000))).reused, true);
  const big = write(path.join(path.dirname(made.file), 'b.png'), 20_000, 2);
  await assert.rejects(importResult(engine, id, {...made, file: big}), {code: 'QUOTA_EXCEEDED'});
  assert.equal(existsSync(big), false);
});

test('a failed or cancelled render leaves no partial export on the quota', async () => {
  const engine = createEngine({dir: temp()});
  const {id} = engine.createProject({name: 'p', brief: {formats: ['landscape']}});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 'a', type: 'title', duration: 2, props: {title: 'T'}}}], {baseRevision: 1});
  const job = engine.requestRender(id, {start: false}).id;
  let partial;
  const done = await runJob(engine.projectDir(id), job, {env: {}, render: async ({outDir}) => { partial = write(path.join(outDir, 'video.mp4'), 10); throw new Error('mock failure'); }});
  assert.equal(done.state, 'failed');
  assert.equal(existsSync(partial), false);
});

const record = (license, extra = {}) => ({status: 'licensed', license, version: '4.0', creator: 'A', sourcePage: 'https://example.org/a', evidence: {note: 'page', checkedAt: '2026-01-01'}, ...extra});

test('records that disagree combine to what both allow, in either order', () => {
  for (const [a, b] of [['CC-BY-NC', 'CC-BY-ND'], ['CC-BY-ND', 'CC-BY-NC']]) {
    const merged = restrictRights(record(a), record(b));
    assert.equal(checkRights(merged, {commercial: true, modify: false}).ok, false);
    assert.equal(checkRights(merged, {commercial: false, modify: true}).ok, false);
    assert.equal(checkRights(merged, {commercial: false, modify: false}).ok, true);
  }
  const kept = restrictRights(record('CC-BY', {expiresAt: '2030-01-01'}), record('CC-BY', {expiresAt: '2028-01-01', consent: false, limitations: ['no logos']}));
  assert.deepEqual([kept.expiresAt, kept.consent, kept.limitations], ['2028-01-01', false, ['no logos']]);
});

test('a second import of the same bytes tightens the project and the catalogue, and never loosens them', async () => {
  const catalogDir = temp();
  const engine = createEngine({dir: temp(), catalogDir, deps: {inspect}});
  const file = write(path.join(temp(), 'a.png'), 100);
  const first = engine.createProject({name: 'one'}).id;
  await engine.importAsset(first, file, {rights: {status: 'owned'}});
  const second = engine.createProject({name: 'two'}).id;
  await engine.importAsset(second, file, {rights: record('CC-BY-NC')});
  const held = () => openCatalog(catalogDir).all()[0].rights;
  assert.equal(held().license, 'CC-BY-NC');
  const again = await engine.importAsset(first, file, {rights: record('CC-BY-NC')});
  assert.equal(again.asset.rights.license, 'CC-BY-NC');
  const relaxed = await engine.importAsset(first, file, {rights: {status: 'owned'}});
  assert.equal(relaxed.asset.rights.license, 'CC-BY-NC');
  assert.equal(relaxed.project.revision, again.project.revision);
  assert.equal(held().license, 'CC-BY-NC');
});

test('declaring a licence again for bytes with unrecorded rights never clears them', () => {
  const tightened = tightenRights({status: 'unverified'}, {status: 'licensed', license: 'CC-BY-NC', version: '4.0', creator: 'x', evidence: {note: 'n'}});
  assert.equal(tightened.status, 'unverified');
  assert.match(tightened.limitations[0], /CC-BY-NC/);
  assert.ok(rightsDetail(tightened, {commercial: false, modify: false, redistribute: false}).problems.some((p) => p.code === 'unknown'));
});
