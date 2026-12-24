// Regressions for defects found in the pre-release review.
import assert from 'node:assert/strict';
import test from 'node:test';
import {applyOps} from '../engine/ops.mjs';
import {cameraAt, carriedState, persistentState, sceneActions} from '../engine/rig-pose.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const directed = () => applyOps(emptyDocument(), [
  {op: 'setCast', cast: [{id: 'ada', name: 'Ada', rig: 'pip'}]},
  {op: 'addScene', scene: {id: 's1', duration: 10, layers: [{id: 'c1', type: 'character', character: 'pip', actorId: 'ada'}],
    camera: {shot: 'wide', track: [{t: 2, shot: 'close', focus: {x: 0.3, y: 0.4}}, {t: 8, shot: 'mid', focus: {x: 0.6, y: 0.5}}]},
    actions: [
      {type: 'walk', actorId: 'ada', at: 0, duration: 2, to: {x: 1, y: 0}},
      {type: 'expression', actorId: 'ada', at: 1, expression: 'happy'},
      {type: 'sit', actorId: 'ada', at: 7, duration: 1},
    ]}},
]);
/** What the person sees of Ada at `t` seconds of the whole video. */
const seen = (doc, t) => {
  let start = 0;
  for (const scene of doc.timeline.scenes) {
    if (t < start + scene.duration) {
      const {offset, sit, expression} = persistentState(sceneActions(scene), 'ada', t - start, carriedState(doc.timeline.scenes, scene.id).actors.ada);
      return {view: cameraAt(scene.camera, t - start), offset, sit, expression};
    }
    start += scene.duration;
  }
};

test('splitting a scene keeps its actions and camera moves in step', () => {
  const doc = directed();
  const split = applyOps(doc, [{op: 'splitScene', sceneId: 's1', at: 5, newId: 's2'}]);
  const [, second] = split.timeline.scenes;
  assert.deepEqual(second.actions.map((a) => [a.type, a.at]), [['walk', 0], ['expression', 0], ['sit', 2]]);
  assert.deepEqual(second.camera.track.map((k) => k.t), [0, 3]);
  for (const t of [1, 4.9, 5, 7.5, 9]) {
    const before = seen(doc, t), after = seen(split, t);
    assert.deepEqual([after.offset, after.sit, after.expression], [before.offset, before.sit, before.expression], `actor at ${t}`);
  }
  for (const t of [1, 4.9, 5, 8, 9]) for (const key of ['scale', 'x', 'y']) assert.ok(Math.abs(seen(split, t).view[key] - seen(doc, t).view[key]) < 0.01, `camera ${key} at ${t}`);
});

test('trimming the start keeps what had already happened', () => {
  const trimmed = applyOps(directed(), [{op: 'trimScene', sceneId: 's1', from: 4, to: 9}]);
  const state = seen(trimmed, 0);
  assert.deepEqual([state.offset, state.expression], [{x: 1, y: 0}, 'happy']);
  assert.equal(trimmed.timeline.scenes[0].actions.find((a) => a.type === 'sit').at, 3);
  // Trimming the end drops what no longer happens.
  const short = applyOps(directed(), [{op: 'trimScene', sceneId: 's1', from: 0, to: 6}]);
  assert.deepEqual(short.timeline.scenes[0].actions.map((a) => a.type), ['walk', 'expression']);
});
