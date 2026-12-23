import assert from 'node:assert/strict';
import {test} from 'node:test';
import {assertDeliverable, confirmUse, creditsFor, creditsText, deliverableReport, obligationsText} from '../engine/assets/index.mjs';

const rights = (license, extra = {}) => ({status: 'licensed', license, version: '4.0', creator: 'A', sourcePage: 'https://example.org/p', evidence: {url: 'https://example.org/l', checkedAt: '2026-01-01'}, ...extra});
const doc = (...assets) => ({brief: {}, audio: {music: [], sfx: []}, timeline: {scenes: [{layers: assets.map((a) => ({assetId: a.id}))}]}, assets});
const asset = (id, r) => ({id, kind: 'image', sha256: `hash-${id}`, rights: r});
const yes = (id, use, accepts, extra = {}) => confirmUse({assetId: id, sha256: `hash-${id}`, use, accepts, by: 'owner', note: 'checked the page', ...extra});

test('only used assets are judged', () => {
  const d = doc(asset('a', rights('CC-BY')));
  d.assets.push(asset('unused', {status: 'unverified'}));
  assert.equal(assertDeliverable(d).items.length, 1);
});

test('unknown, NC, ND and SA stay blocked until a person confirms that file and use', () => {
  const d = doc(asset('u', {status: 'unverified'}), asset('n', rights('CC-BY-NC')), asset('s', rights('CC-BY-SA')));
  assert.throws(() => assertDeliverable(d, {use: 'noncommercial'}), (e) => e.code === 'RIGHTS_REFUSED');
  const confirmations = [yes('u', 'noncommercial', ['unknown']), yes('n', 'noncommercial', ['NC']), yes('s', 'noncommercial', ['SA'])];
  const report = assertDeliverable(d, {use: 'noncommercial', confirmations});
  assert.deepEqual(report.items.map((i) => i.status), ['confirmed', 'confirmed', 'confirmed']);
  assert.match(obligationsText(report), /not verified by the engine: owner confirmed/);
  // Another use, or a changed file, needs its own confirmation.
  assert.equal(deliverableReport(d, {use: 'commercial', confirmations}).blocked.length, 3);
  d.assets[0].sha256 = 'other';
  assert.equal(deliverableReport(d, {use: 'noncommercial', confirmations}).blocked.length, 1);
});

test('a forbidden use needs a separate permission', () => {
  const d = doc(asset('n', rights('CC-BY-NC')));
  assert.equal(deliverableReport(d, {confirmations: [yes('n', 'commercial', ['NC'])]}).ok, false);
  assert.equal(deliverableReport(d, {confirmations: [yes('n', 'commercial', ['NC'], {permission: 'email from the creator'})]}).ok, true);
});

test('an incomplete record cannot be confirmed away, and confirmations are not invented', () => {
  const d = doc(asset('a', rights('CC-BY', {creator: ''})));
  assert.equal(deliverableReport(d, {confirmations: [yes('a', 'commercial', ['unknown'])]}).ok, false);
  assert.throws(() => confirmUse({assetId: 'a', use: 'commercial', accepts: ['unknown'], by: '', note: 'x'}), (e) => e.code === 'BAD_REQUEST');
});

test('credits.txt carries the obligations', () => {
  assert.match(creditsText(creditsFor(doc(asset('s', rights('CC-BY-SA'))))), /Obligations:\n- s: .*share adaptations/);
});

test('pictures of sets and character atlases, and extra sound tracks, are judged and credited too', () => {
  const d = doc();
  d.assets = ['backdrop', 'atlas', 'rain', 'spare'].map((id) => asset(id, rights('CC-BY-NC')));
  d.sets = [{id: 'room', name: 'Room', background: [{assetId: 'backdrop'}]}, {id: 'unused', name: 'Unused', background: [{assetId: 'spare'}]}];
  d.characters = [{rigVersion: 1, id: 'kid', license: 'CC0-1.0', size: {width: 10, height: 10}, parts: [{id: 'body'}], atlases: [{id: 'at', assetId: 'atlas', width: 8, height: 8, sprites: {}}]}];
  d.cast = [{id: 'sam', name: 'Sam', rig: 'kid'}];
  d.timeline.scenes = [{id: 's', setId: 'room', layers: [{id: 'c', type: 'character', actorId: 'sam'}]}];
  d.audio.tracks = [{id: 't', kind: 'ambience', assetId: 'rain'}];
  assert.deepEqual(deliverableReport(d).blocked.map((i) => i.assetId), ['backdrop', 'atlas', 'rain']);
  assert.deepEqual(creditsFor(d).items.map((i) => i.assetId), ['backdrop', 'atlas', 'rain']);
});

test('a confirmation written into the asset record itself does not count', () => {
  const d = doc(asset('u', {status: 'unverified', confirmations: [yes('u', 'commercial', ['unknown'])]}));
  assert.equal(deliverableReport(d).ok, false);
});
