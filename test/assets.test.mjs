import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {checkRights, creditsFor, isPublicAddress, openCatalog, openverse, safeFetch, searchAssets, submitGeneration} from '../engine/assets/index.mjs';

const rights = (license, extra = {}) => ({license, version: '4.0', creator: 'A', sourcePage: 'https://example.org/p', evidence: {url: 'https://example.org/l', checkedAt: '2026-01-01'}, ...extra});
const code = (c) => (error) => error.code === c;

test('unknown and ambiguous rights are refused', () => {
  for (const bad of [undefined, {status: 'unverified'}, rights('free'), rights('CC-BY', {version: undefined}), rights('CC-BY', {evidence: {}})]) {
    assert.equal(checkRights(bad).ok, false);
  }
});

test('NC, ND, BY and SA', () => {
  assert.equal(checkRights(rights('CC-BY-NC')).ok, false);
  assert.equal(checkRights(rights('CC-BY-NC'), {commercial: false}).ok, true);
  assert.equal(checkRights(rights('CC-BY-ND')).ok, false);
  assert.equal(checkRights(rights('CC-BY-ND'), {modify: false}).ok, true);
  assert.equal(checkRights(rights('CC-BY-ND', {type: 'audio'}), {modify: false}).ok, false);
  assert.match(checkRights(rights('CC-BY-SA')).obligations.join(' '), /credit.*share adaptations/);
  assert.equal(checkRights(rights('CC-BY', {creator: ''})).ok, false);
});

test('credits cover used assets only and name the unverified ones', () => {
  const doc = {
    brief: {}, audio: {music: [{assetId: 'm'}], sfx: []}, timeline: {scenes: [{layers: [{assetId: 'u'}]}]},
    assets: [{id: 'm', name: 'song', rights: rights('CC-BY')}, {id: 'u', rights: {status: 'unverified'}}, {id: 'unused', rights: rights('CC-BY')}],
  };
  const credits = creditsFor(doc);
  assert.deepEqual(credits.items.map((i) => i.assetId), ['m']);
  assert.match(credits.text, /"song" by A, CC BY 4\.0/);
  assert.deepEqual(credits.unverified, ['u']);
});

test('private, local and wrapped addresses are not public', () => {
  for (const a of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '2002:7f00:1::']) assert.equal(isPublicAddress(a), false, a);
  for (const a of ['93.184.216.34', '2606:4700::1111']) assert.equal(isPublicAddress(a), true, a);
});

const answer = (status, headers, body = []) => ({status, headers: {get: (n) => headers[n] ?? null}, body});
const lookup = async (host) => [{address: host === 'inner.test' ? '10.0.0.1' : '93.184.216.34', family: 4}];
const options = (fetch) => ({allowHosts: ['ok.test', 'inner.test'], types: ['image/png'], maxBytes: 4, fetch, lookup});

test('fetching checks scheme, host, every redirect, type and size', async () => {
  const never = async () => assert.fail('must not connect');
  for (const url of ['http://ok.test/', 'https://other.test/', 'https://inner.test/', 'https://u:p@ok.test/']) await assert.rejects(safeFetch(url, options(never)), code('FETCH_REFUSED'));
  await assert.rejects(safeFetch('https://ok.test/', options(async () => answer(302, {location: 'https://inner.test/x'}))), code('FETCH_REFUSED'));
  await assert.rejects(safeFetch('https://ok.test/', options(async () => answer(200, {'content-type': 'text/html'}))), code('FETCH_REFUSED'));
  await assert.rejects(safeFetch('https://ok.test/', options(async () => answer(200, {'content-type': 'image/png'}, [Buffer.alloc(5)]))), code('FETCH_REFUSED'));
});

test('online search stays off unless a person turns it on', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-catalog-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const catalog = openCatalog(dir);
  const item = {kind: 'image', title: 'Red pizza', sha256: 'abc', rights: rights('CC-BY')};
  assert.equal(catalog.add(item).reused, false);
  assert.equal(catalog.add(item).reused, true);
  const provider = openverse({fetch: async () => assert.fail('no network'), lookup});
  const found = await searchAssets('pizza', {catalog, providers: [provider]});
  assert.equal(found.results.length, 1);
  assert.match(found.notes[0], /off/);
  await assert.rejects(provider.search('pizza'), code('NETWORK_DISABLED'));
});

test('Openverse results are mapped with reported evidence', async () => {
  const body = {results: [{id: 'x', title: 'T', url: 'https://upload.wikimedia.org/x.jpg', license: 'by', license_version: '4.0', creator: 'C', foreign_landing_url: 'https://example.org/x'}, {id: 'y', url: 'https://a.test/y', license: 'unknown'}]};
  const provider = openverse({lookup, fetch: async () => answer(200, {'content-type': 'application/json'}, [Buffer.from(JSON.stringify(body))])});
  const [first, ...rest] = await provider.search('t', {allowNetwork: true});
  assert.equal(rest.length, 0);
  assert.match(checkRights(first.rights).obligations.join(' '), /confirm the licence/);
});

test('generation needs an enabled provider', async () => {
  await assert.rejects(submitGeneration('none', {kind: 'video'}), code('UNAVAILABLE'));
});
