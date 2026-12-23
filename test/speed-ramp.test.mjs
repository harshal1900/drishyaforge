// Continuous speed ramps: the curve, the operation, and what the composition and the mix make of it. Numbers only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {planMix} from '../engine/audio/plan.mjs';
import {applyOps} from '../engine/ops.mjs';
import {MAX_PIECES, rampPieces, sourceSeconds, speedAt, timeAtSource} from '../engine/ramp.mjs';
import {ENGINE_SOURCES} from '../engine/render/cache.mjs';
import {emptyDocument, validateDocument} from '../engine/schema.mjs';
import {captionCues, sourceTimeMap} from '../engine/timing.mjs';
import {clipAudio} from '../src/timeline/audio.ts';

const doc = () => applyOps({...emptyDocument(), assets: [{id: 'v1', kind: 'video', file: 'sources/a.mp4', duration: 30, width: 1920, height: 1080, hasAudio: true}]},
  [{op: 'addScene', scene: {id: 's1', duration: 6, layers: [{id: 'l1', type: 'video', assetId: 'v1'}]}}]);
const ramped = () => applyOps(doc(), [{op: 'speedRamp', sceneId: 's1', from: 1, to: 2}]);
const clip = (d) => d.timeline.scenes[0].layers[0];

test('the curve is continuous and its integral is the source time', () => {
  const layer = clip(ramped());
  assert.equal(ramped().timeline.scenes.length, 1);
  assert.equal(ramped().timeline.scenes[0].duration, 4);
  assert.ok(Math.abs(sourceSeconds(layer, 4) - 6) < 1e-9);
  let sum = 0;
  for (let i = 0; i < 4000; i++) sum += speedAt(layer, (i + 0.5) / 1000) / 1000;
  assert.ok(Math.abs(sum - 6) < 1e-6);
  for (let t = 0; t < 4; t += 0.01) assert.ok(Math.abs(speedAt(layer, t + 0.01) - speedAt(layer, t)) < 0.01);
  assert.ok(Math.abs(timeAtSource(layer, sourceSeconds(layer, 2.5)) - 2.5) < 1e-6);
});

test('the composition and the mix play the sound as tempo pieces that cover the same source', () => {
  const d = ramped();
  const pieces = rampPieces(clip(d), 120, 30);
  assert.equal(pieces.reduce((n, p) => n + p.frames, 0), 120);
  assert.ok(Math.abs(pieces.reduce((n, p) => n + (p.speed * p.frames) / 30, 0) - 6) < 0.01);
  const sounds = clipAudio(d);
  assert.equal(sounds.length, pieces.length);
  assert.deepEqual(sounds.map((s) => [s.from, s.layer.speed]), pieces.map((p) => [p.from, p.speed]));
  const tracks = planMix(d).tracks.filter((t) => t.kind === 'source');
  assert.equal(tracks.length, pieces.length);
  assert.ok(tracks.every((t, i) => !i || Math.abs(t.start - tracks[i - 1].end) < 0.002));
  assert.equal(tracks.at(-1).end, 4);
});

test('captions, the time map and a split follow the curve', () => {
  const d = applyOps(ramped(), [{op: 'setTranscript', assetId: 'v1', segments: [{start: 0, end: 3, text: 'first'}, {start: 3, end: 6, text: 'second'}]}]);
  const [first, second] = captionCues(d);
  assert.ok(first.end > 2 && first.end < 3, 'slow first, so half the source takes more than half the time');
  assert.equal(second.end, 4);
  assert.equal(sourceTimeMap(d, 'v1')[0].end, 4);
  const split = applyOps(d, [{op: 'splitScene', sceneId: 's1', at: 2}]);
  const [a, b] = split.timeline.scenes.map((s) => s.layers[0]);
  assert.ok(Math.abs(b.in - sourceSeconds(a, 2)) < 0.002);
  assert.ok(Math.abs(speedAt(b, 0) - 1.5) < 0.002);
  assert.ok(Math.abs(b.in + sourceSeconds(b, 2) - 6) < 0.005);
});

test('a ramp that cannot be played is refused, and the composition draws one that can', () => {
  const bad = (changes) => assert.throws(() => applyOps(ramped(), [{op: 'updateLayer', sceneId: 's1', layerId: 'l1', changes}]), {code: 'VALIDATION_FAILED'});
  bad({speed: 2});
  bad({ramp: [{t: 0, speed: 9}]});
  bad({ramp: [{t: 1, speed: 1}, {t: 1, speed: 2}]});
  assert.throws(() => applyOps(ramped(), [{op: 'cutSourceRanges', sceneId: 's1', layerId: 'l1', ranges: [{from: 1, to: 2}]}]), {code: 'OP_INVALID'});
  assert.deepEqual(validateDocument(ramped()), []);
  assert.match(readFileSync('src/timeline/Layers.tsx', 'utf8'), /sourceSeconds\(layer, t\)/);
  assert.ok(ENGINE_SOURCES.includes('engine/ramp.mjs'));
});

test('a very long ramp stays within a bounded number of sound pieces and still covers its source', () => {
  const layer = {ramp: [{t: 0, speed: 0.25}, {t: 3600, speed: 4}]};
  const pieces = rampPieces(layer, 3600 * 30, 30);
  assert.ok(pieces.length <= MAX_PIECES);
  assert.ok(Math.abs(pieces.reduce((n, p) => n + (p.speed * p.frames) / 30, 0) - sourceSeconds(layer, 3600)) < 0.5);
});
