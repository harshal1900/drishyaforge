// Named sources are fetched through a fake transport: no network.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';
import {pageText} from '../engine/source-fetch.mjs';

const PAGE = '<html><head><title>Bakery &amp; hours</title><script>var x = "opens at 9"</script></head><body><!-- hidden --><p>The bakery <b>opens at 6</b> every morning.</p></body></html>';
const answer = (body, type = 'text/html; charset=utf-8', status = 200, headers = {}) => ({status, headers: {get: (n) => ({'content-type': type, ...headers})[n] ?? null}, body: [Buffer.from(body)]});
const lookup = async () => [{address: '93.184.216.34', family: 4}];

const setup = (t, {fetch = async () => answer(PAGE), options = {}, env = {DRISHYAFORGE_MEDIA_CONSENT: 'send-media-requests'}, address = lookup} = {}) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-source-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const asked = [];
  const engine = createEngine({dir: path.join(root, 'projects'), deps: {env, lookup: address, assetFetch: async (url) => { asked.push(url); return fetch(url); }}, ...options});
  const {id} = engine.createProject({name: 'S'});
  return {root, engine, id, asked};
};
const request = {sources: [{id: 'shop', url: 'https://example.com/hours', kind: 'official'}], claims: [{text: 'The bakery opens at 6', evidence: [{sourceId: 'shop', quote: 'The bakery opens at 6 every morning.'}]}], fetch: true, consent: true};

test('page text drops scripts and comments and decodes entities', () => {
  assert.deepEqual(pageText(PAGE), {title: 'Bakery & hours', text: 'The bakery opens at 6 every morning.'});
});

test('a hostile page is read in reasonable time and unknown entities stay as written', () => {
  const started = Date.now();
  for (const page of ['<a'.repeat(500_000), '<p '.repeat(300_000), '<title'.repeat(150_000) + '>']) pageText(page);
  assert.ok(Date.now() - started < 5000);
  assert.equal(pageText('<p>&constructor; &toString; &AMP;</p>').text, '&constructor; &toString; &');
});

test('a named source is read and backs the claim; the command line can ask for it', async (t) => {
  const {root, engine, id, asked} = setup(t);
  const report = await engine.checkResearch(id, request);
  assert.equal(report.research.claims[0].status, 'supported');
  assert.equal(report.research.sources[0].title, 'Bakery & hours');
  const file = path.join(root, 'in.json');
  writeFileSync(file, JSON.stringify({sources: request.sources, claims: request.claims}));
  assert.equal((await run(['research', id, file, '--fetch'], engine)).ready, true);
  assert.deepEqual(asked, ['https://example.com/hours', 'https://example.com/hours']);
});

test('nothing is requested without consent or for remote clients, and unsafe answers are refused', async (t) => {
  const plain = setup(t);
  await assert.rejects(plain.engine.checkResearch(plain.id, {...request, consent: false}), {code: 'CONSENT_REQUIRED'});
  await assert.rejects(plain.engine.checkResearch(plain.id, {...request, fetch: false}), {code: 'BAD_REQUEST'});
  const off = setup(t, {env: {}});
  await assert.rejects(off.engine.checkResearch(off.id, request), {code: 'CONSENT_REQUIRED'});
  const remote = setup(t, {options: {remote: true}});
  await assert.rejects(remote.engine.checkResearch(remote.id, request), {code: 'NOT_ENTITLED'});
  const inside = setup(t, {address: async () => [{address: '127.0.0.1', family: 4}]});
  await assert.rejects(inside.engine.checkResearch(inside.id, request), {code: 'FETCH_REFUSED'});
  assert.equal(plain.asked.length + off.asked.length + remote.asked.length + inside.asked.length, 0);
  for (const bad of [answer('x'.repeat(3 * 1024 ** 2)), answer('{}', 'application/json'), answer('', 'text/html', 302, {location: 'https://elsewhere.example/'})]) {
    const {engine, id} = setup(t, {fetch: async () => bad});
    await assert.rejects(engine.checkResearch(id, request), {code: 'FETCH_REFUSED'});
  }
});
