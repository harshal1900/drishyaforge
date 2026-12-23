import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {openCatalog, planAssets} from '../engine/assets/index.mjs';

const rights = {license: 'CC0', sourcePage: 'https://example.org/p', evidence: {url: 'https://example.org/l', checkedAt: '2026-01-01'}};
const image = (title, extra = {}) => ({kind: 'image', title, sha256: title, rights, ...extra});
const temp = (t) => { const dir = mkdtempSync(path.join(tmpdir(), 'df-disc-')); t.after(() => rmSync(dir, {recursive: true, force: true})); return dir; };

test('own, then catalog, then free, then approved paid, without downloading', async (t) => {
  const catalog = openCatalog(temp(t));
  catalog.add(image('red pizza'));
  const asked = [];
  const provider = (id, paid, results) => ({id, paid, search: async (q) => { asked.push(`${id}:${q}`); return results; }, download: () => assert.fail('no download')});
  const providers = [provider('money', true, [image('moon')]), provider('open', false, [])];
  const needs = [{id: '1', query: 'dog', kind: 'image'}, {id: '2', query: 'pizza', kind: 'image'}, {id: '3', query: 'moon', kind: 'image'}];
  const options = {userAssets: [{id: 'a', name: 'dog.png', kind: 'image'}], catalog, providers, allowNetwork: true};
  const first = await planAssets(needs, options);
  assert.deepEqual(first.plan.map((p) => p.selected?.tier ?? null), ['own', 'catalog', null]);
  assert.deepEqual(asked, ['open:moon']);
  assert.match(first.plan[2].missing.proposals.join(), /approve the paid service money/);
  const second = await planAssets(needs, {...options, approvedPaid: ['money']});
  assert.equal(second.plan[2].selected.tier, 'paid');
  const offline = await planAssets(needs, {...options, allowNetwork: false});
  assert.match(offline.notes[0], /off/);
});

test('tenants are separate, items expire and deletion stays inside the catalog', (t) => {
  const dir = temp(t);
  let time = Date.parse('2026-01-01');
  const a = openCatalog(dir, {tenant: 'a', now: () => time}), b = openCatalog(dir, {tenant: 'b'});
  const outside = path.join(dir, 'keep.txt');
  writeFileSync(outside, 'x');
  mkdirSync(path.join(dir, 'tenants/a'), {recursive: true});
  writeFileSync(path.join(dir, 'tenants/a/one.png'), 'x');
  a.add(image('one', {file: 'one.png'}));
  a.add(image('two', {file: '../../keep.txt', expiresAt: '2026-02-01'}));
  assert.equal(b.search().length, 0);
  assert.throws(() => b.remove('one'), (e) => e.code === 'NOT_FOUND');
  assert.throws(() => openCatalog(dir, {tenant: '../a'}), (e) => e.code === 'BAD_REQUEST');
  a.remove('one');
  assert.equal(existsSync(path.join(dir, 'tenants/a/one.png')), false);
  time = Date.parse('2026-03-01');
  assert.equal(a.search().length, 0);
  assert.equal(a.purgeExpired(), 1);
  assert.ok(existsSync(outside));
});
