// Wikimedia Commons and Freesound adapters against fake answers: nothing is sent. The shapes are assumed, not verified.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {checkRights} from '../engine/assets/rights.mjs';
import {commonsLicense, freesoundLicense, stockFromEnv} from '../engine/providers/stock.mjs';
import {STOCK_IDS} from '../engine/providers/index.mjs';

const answer = (body, seen) => async (url, options) => {
  seen.push({url: new URL(url), options});
  return new Response(JSON.stringify(body), {headers: {'content-type': 'application/json'}});
};
const now = () => '2026-01-01T00:00:00.000Z';
const page = (pageid, license, extra = {}) => ({pageid, index: pageid, title: `File:${pageid}.jpg`, imageinfo: [{
  url: `https://upload.wikimedia.org/${pageid}.jpg`, descriptionurl: `https://commons.wikimedia.org/wiki/File:${pageid}.jpg`, thumburl: 'https://upload.wikimedia.org/t.jpg',
  mime: 'image/jpeg', timestamp: '2025-05-05T00:00:00Z', sha1: 'abc', extmetadata: {License: {value: license}, Artist: {value: '<a href="x">Ann &amp; Bo</a>'}}, ...extra}]});

test('only licences that can be named exactly are kept', () => {
  assert.deepEqual(commonsLicense('cc-by-nc-sa-3.0'), {license: 'CC-BY-NC-SA', version: '3.0'});
  for (const no of ['cc-by-sa-3.0-de', 'gfdl', 'fair use', 'cc-by-9.0', '', undefined]) assert.equal(commonsLicense(no), null, no);
  assert.deepEqual(freesoundLicense('http://creativecommons.org/publicdomain/zero/1.0/'), {license: 'CC0', version: '1.0'});
  for (const no of ['http://creativecommons.org/licenses/sampling+/1.0/', 'https://evil.example/licenses/by/4.0/', undefined]) assert.equal(freesoundLicense(no), null, no);
});

test('Commons results carry licence, creator, source page and version; NC and ND are refused for use', async () => {
  const seen = [];
  const body = {query: {pages: [page(2, 'cc-by-nd-4.0'), page(1, 'cc-by-4.0'), page(3, 'cc-by-nc-4.0'), page(4, 'gfdl'), page(5, 'cc0', {mime: 'image/svg+xml'})]}};
  const source = stockFromEnv('wikimedia', {}, {fetch: answer(body, seen), now});
  const found = await source.search('hill', {kind: 'image', limit: 5});
  assert.equal(seen[0].url.hostname, 'commons.wikimedia.org');
  assert.deepEqual(found.map((i) => i.ref), ['wikimedia:image:1', 'wikimedia:image:2', 'wikimedia:image:3']);
  const {rights} = found[0];
  assert.deepEqual([rights.license, rights.version, rights.creator], ['CC-BY', '4.0', 'Ann & Bo']);
  assert.match(rights.sourcePage, /wiki\/File:1/);
  assert.match(rights.sourceVersion, /sha1:abc/);
  assert.deepEqual(found.map((i) => checkRights(i.rights).ok), [true, false, false]);
});

test('Freesound needs a key from the environment, which stays in the header', async () => {
  assert.equal(stockFromEnv('freesound', {}, {}), null);
  const seen = [];
  const result = (id, license) => ({id, name: 'rain', username: 'cat', license, url: `https://freesound.org/s/${id}/`, previews: {'preview-hq-mp3': `https://cdn.freesound.org/${id}.mp3`}, duration: 3});
  const body = {results: [result(1, 'https://creativecommons.org/licenses/by/4.0/'), result(2, 'http://creativecommons.org/licenses/sampling+/1.0/')]};
  const source = stockFromEnv('freesound', {FREESOUND_API_KEY: 'test-key'}, {fetch: answer(body, seen), now});
  const found = await source.search('rain', {kind: 'audio'});
  assert.equal(found.length, 1);
  assert.equal(seen[0].options.headers.authorization, 'Token test-key');
  assert.ok(!seen[0].url.href.includes('test-key') && !JSON.stringify(found).includes('test-key'));
  assert.equal(checkRights(found[0].rights).ok, true);
  assert.ok(STOCK_IDS.includes('freesound') && STOCK_IDS.includes('wikimedia'));
});
