// Pose runtime: pure numbers, no media.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {actorState, apply, blinkAt, cameraAt, cameraTransform, carriedState, persistentState, solvePose, speakersAt} from '../engine/rig-pose.mjs';
import rig from '../src/characters/rigs/adult.json' with {type: 'json'};

const near = (a, b, slack = 1e-6) => assert.ok(Math.abs(a - b) <= slack, `${a} is not ${b}`);
const scene = (extra) => ({id: 's', duration: 10, actions: [], mouthCues: [], ...extra});

test('walking in and sitting down interpolate and then stay', () => {
  const actions = [{type: 'enter', actorId: 'a', at: 1, duration: 2, easing: 'linear'}, {type: 'sit', actorId: 'a', at: 4, duration: 1}];
  near(persistentState(actions, 'a', 2).offset.x, -1);
  assert.equal(persistentState(actions, 'a', 2).walking, 1);
  const end = persistentState(actions, 'a', 9);
  near(end.offset.x, 0); near(end.sit, 1); assert.equal(end.walking, 0);
  assert.equal(persistentState(actions, 'other', 9).sit, 0);
});

test('actors and props carry into the next scene of the same set only', () => {
  const first = scene({id: 'one', setId: 'cafe', actions: [{type: 'sit', actorId: 'a'}, {type: 'hold', actorId: 'a', propId: 'cup'}, {type: 'place', actorId: 'b', propId: 'card', to: {x: 0.2, y: 0.7}}]});
  const carry = carriedState([first, scene({id: 'two', setId: 'cafe'})], 'two');
  assert.equal(carry.actors.a.sit, 1);
  assert.equal(carry.actors.a.holding.R, 'cup');
  assert.deepEqual(carry.props.card, {x: 0.2, y: 0.7});
  assert.deepEqual(carriedState([first, scene({id: 'two', setId: 'street'})], 'two').actors, {});
});

test('only the speaker moves their mouth; narration and listeners do not', () => {
  const s = scene({speakerId: null, mouthCues: [{start: 1, end: 2, viseme: 'aa'}]});
  const lines = [{start: 1, end: 3, speakerId: 'a'}, {start: 4, end: 5, speakerId: 'narrator'}, {start: 6, end: 7}];
  const at = (actorId, t, extra) => actorState({scene: s, actorId, t, lines, ...extra});
  assert.equal(at('a', 1.5).mouth.viseme, 'aa');
  assert.equal(at('b', 1.5).mouth.viseme, 'rest');
  assert.equal(at('b', 1.5).listeningTo, 'a');
  assert.equal(at('a', 4.5).mouth.viseme, 'rest');
  assert.deepEqual(speakersAt(s, lines, 6.5), []);
  // Overlapping speech: an uncredited cue cannot be given to either of them.
  assert.equal(actorState({scene: s, actorId: 'a', t: 1.5, lines: [...lines, {start: 1, end: 3, speakerId: 'b'}]}).mouth.viseme, 'rest');
});

test('approximate mouths happen only when asked and are flagged', () => {
  const s = scene({speakerId: 'a'});
  const lines = [{start: 0, end: 5}];
  const shapes = (approximate) => new Set(Array.from({length: 40}, (_, i) => actorState({scene: s, actorId: 'a', t: i / 10, lines, approximate}).mouth.viseme));
  assert.deepEqual([...shapes(false)], ['rest']);
  assert.ok(shapes(true).size > 1);
  assert.equal(actorState({scene: s, actorId: 'a', t: 1, lines, approximate: true}).mouth.approximate, true);
});

test('the pose is deterministic, follows the hierarchy and aims a reaching arm', () => {
  const s = scene({actions: [{type: 'point', actorId: 'a', at: 0, duration: 3, hand: 'right', target: {x: 1000, y: 260}}]});
  const state = actorState({scene: s, actorId: 'a', t: 2});
  const pose = solvePose(rig, state);
  assert.deepEqual(pose, solvePose(rig, actorState({scene: s, actorId: 'a', t: 2})));
  assert.ok(pose.anchors.handR.x > 420, 'the pointing hand reaches out to the right');
  near(pose.anchors.handR.y, 260, 12);
  const rest = solvePose(rig, actorState({scene: scene(), actorId: 'a', t: 2}));
  const seated = solvePose(rig, {...actorState({scene: scene(), actorId: 'a', t: 2}), sit: 1});
  assert.ok(seated.anchors.head.y - rest.anchors.head.y > 60, 'sitting lowers the whole upper body');
  assert.deepEqual(apply([1, 0, 0, 1, 5, 6], {x: 1, y: 1}), {x: 6, y: 7});
});

test('blinks come and go', () => {
  const shut = Array.from({length: 300}, (_, i) => blinkAt(i / 30, 3)).filter(Boolean).length;
  assert.ok(shut > 0 && shut < 30);
});

test('the camera eases, cuts, follows an actor and never shows past the edge', () => {
  const camera = {shot: 'wide', track: [{t: 2, shot: 'close', focusActor: 'a', easing: 'linear'}, {t: 4, shot: 'wide', cut: true}]};
  const where = () => ({x: 0.9, y: 0.4});
  near(cameraAt(camera, 1, where).scale, 1.7);
  near(cameraAt(camera, 3, where).scale, 2.4);
  near(cameraAt(camera, 4, where).scale, 1);
  const tr = cameraTransform(cameraAt(camera, 3, where));
  assert.ok(Math.abs(tr.x) <= (tr.scale - 1) * 50 + 1e-9);
  assert.ok(cameraTransform({scale: 2, x: 0.5, y: 0.5}, 0.5).scale < 2);
  assert.deepEqual(cameraTransform(cameraAt(undefined, 5)), {scale: 1, x: 0, y: 0});
});
