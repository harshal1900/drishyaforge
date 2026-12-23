import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applyOps} from '../engine/ops.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const doc = () => ({...emptyDocument(), assets: [{id: 'a1', kind: 'audio', file: 'sources/bed.wav', name: 'bed'}], timeline: {fps: 25, scenes: [{id: 's', duration: 4, layers: [], narration: []}]}});

test('tracks are added, changed and removed by operation, and stay valid', () => {
  const added = applyOps(doc(), [{op: 'addTrack', track: {id: 't1', kind: 'music', assetId: 'a1'}}]);
  const changed = applyOps(added, [{op: 'updateTrack', trackId: 't1', changes: {gainDb: -6}}]);
  assert.equal(changed.audio.tracks[0].gainDb, -6);
  assert.deepEqual(applyOps(changed, [{op: 'removeTrack', trackId: 't1'}]).audio.tracks, []);
  assert.throws(() => applyOps(changed, [{op: 'updateTrack', trackId: 'nope', changes: {}}]), /no track/);
  assert.throws(() => applyOps(changed, [{op: 'updateTrack', trackId: 't1', changes: {speed: 0}}]), {code: 'VALIDATION_FAILED'});
});
