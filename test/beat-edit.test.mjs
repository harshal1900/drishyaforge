// Beat times given as numbers; nothing is decoded.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cueMusic, proposeBeatEdits, timelineBeats} from '../engine/audio/beat-edit.mjs';
import {applyOps} from '../engine/ops.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const doc = () => {
  const d = emptyDocument({});
  d.assets.push({id: 'm', kind: 'audio', file: 'm.wav', duration: 4});
  d.timeline.scenes = [{id: 'a', duration: 2.9, layers: []}, {id: 'b', duration: 3.1, layers: [], narration: []},
    {id: 'c', duration: 3.1, layers: [], narration: [{id: 'n', text: 'x', seconds: 3.05}]}, {id: 'd', duration: 3, layers: []}];
  d.audio.music.push({id: 'bed', assetId: 'm', loop: true});
  return d;
};
const beats = {beats: [0, 1, 2, 3], confidence: 0.8};

test('beats repeat with the loop and follow the crop', () => {
  const d = doc();
  assert.deepEqual(timelineBeats(d, 'bed', [1]), [1, 5, 9]);
  Object.assign(d.audio.music[0], {start: 2, in: 1, loop: false});
  assert.deepEqual(timelineBeats(d, 'bed', [0, 1, 3]), [2, 4]);
});

test('nearby cuts move onto beats as valid operations; speech is kept', () => {
  const d = doc();
  const out = proposeBeatEdits(d, {trackId: 'bed', beats});
  assert.deepEqual(out.ops, [{op: 'updateScene', sceneId: 'a', changes: {duration: 3}}, {op: 'updateScene', sceneId: 'b', changes: {duration: 3}}]);
  assert.equal(applyOps(d, out.ops).timeline.scenes[0].duration, 3);
  // After those moves the third cut falls at 9.1; scene c cannot shrink to reach the beat at 9.
  assert.deepEqual(out.skipped, [{sceneId: 'c', reason: 'the narration needs the time'}]);
  assert.deepEqual(proposeBeatEdits(d, {trackId: 'bed', beats: {...beats, confidence: 0.1}}).ops, []);
});

test('a cue lands on its moment, cropping the file when it must', () => {
  const d = doc();
  assert.deepEqual(cueMusic(d, {trackId: 'bed', cueSeconds: 2.1, sceneId: 'b', beats}).ops[0].changes, {start: 0.9});
  assert.deepEqual(cueMusic(d, {trackId: 'bed', cueSeconds: 3.5, atSeconds: 1}).ops[0].changes, {start: 0, in: 2.5});
  assert.throws(() => cueMusic(d, {trackId: 'bed', sceneId: 'none'}), {code: 'BAD_REQUEST'});
});
