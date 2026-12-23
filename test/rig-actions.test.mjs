// Interactions, layer motion, anchoring and continuity. Pure numbers, no media.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {castProblems} from '../engine/rig.mjs';
import {actorState, carriedState, persistentState, propState, sceneActions, solvePose} from '../engine/rig-pose.mjs';
import {anchorShift, contactPoint, sceneryProblems} from '../engine/rig-stage.mjs';
import rig from '../src/characters/rigs/adult.json' with {type: 'json'};

const scene = (extra) => ({id: 's', duration: 10, actions: [], layers: [], ...extra});

test('layer motion acts like an action, timed from the layer', () => {
  const s = scene({layers: [{type: 'character', actorId: 'a', at: 2, motion: {channel: 'sit', at: 1, duration: 1}}]});
  assert.equal(sceneActions(s)[0].at, 3);
  assert.equal(actorState({scene: s, actorId: 'a', t: 2.5}).sit, 0);
  assert.equal(actorState({scene: s, actorId: 'a', t: 5}).sit, 1);
  assert.equal(carriedState([s, scene({id: 'next'})], 'next').actors.a.sit, 1);
  const still = scene({layers: [{type: 'character', actorId: 'a', motion: {channel: 'breath', amount: 0}}]});
  assert.equal(Math.abs(actorState({scene: still, actorId: 'a', t: 1}).breath), 0);
  const reach = scene({layers: [{type: 'character', actorId: 'a', motion: {channel: 'reach', duration: 3}}]});
  assert.ok(solvePose(rig, actorState({scene: reach, actorId: 'a', t: 2})).anchors.handR.x > 330);
});

test('a prop is passed between actors, put down, and remembered across a cutaway', () => {
  const one = scene({id: 'one', setId: 'cafe', actions: [
    {type: 'hold', actorId: 'a', propId: 'cup'},
    {type: 'give', actorId: 'a', targetId: 'b', propId: 'cup', at: 2, duration: 1},
    {type: 'place', actorId: 'b', propId: 'cup', at: 5, to: {x: 0.3, y: 0.6}},
  ]});
  assert.equal(persistentState(one.actions, 'a', 3).holding.R, undefined);
  assert.equal(persistentState(one.actions, 'b', 3).holding.R, 'cup');
  assert.equal(persistentState(one.actions, 'b', 6).holding.R, undefined);
  assert.deepEqual(propState(one, 4), {});
  assert.deepEqual(propState(one, 6).cup, {x: 0.3, y: 0.6});
  const scenes = [one, scene({id: 'insert'}), scene({id: 'back', setId: 'cafe'})];
  assert.deepEqual(carriedState(scenes, 'back').props.cup, {x: 0.3, y: 0.6});
  assert.deepEqual(carriedState(scenes, 'insert').props, {});
});

test('typing, looking and waiting to enter', () => {
  const s = scene({actions: [{type: 'type', actorId: 'a', propId: 'laptop', duration: 4}, {type: 'look', actorId: 'b', targetId: 'a'}, {type: 'enter', actorId: 'c', at: 5}]});
  const look = (name) => ({a: {x: 0, y: 0}, b: {x: 500, y: 0}, laptop: {x: 200, y: 400}})[name];
  const typist = actorState({scene: s, actorId: 'a', t: 2, look});
  assert.ok(typist.typing.weight > 0);
  assert.notDeepEqual(solvePose(rig, typist).anchors.handL, solvePose(rig, {...typist, time: 2.1}).anchors.handL);
  assert.ok(actorState({scene: s, actorId: 'b', t: 1, look}).headTurn < 0);
  assert.equal(actorState({scene: s, actorId: 'c', t: 1}).away, true);
  assert.equal(actorState({scene: s, actorId: 'c', t: 8}).away, false);
});

test('anchoring brings the rig to the prop and walking off lets go', () => {
  const actions = [{type: 'anchor', actorId: 'a', propId: 'chair'}, {type: 'walk', actorId: 'a', at: 4, to: {x: 1, y: 0}}];
  assert.equal(persistentState(actions, 'a', 2).anchor.weight, 1);
  assert.equal(persistentState(actions, 'a', 5).anchor, undefined);
  const prop = {id: 'chair', at: {x: 0.5, y: 0.5}, size: {w: 0.2, h: 0.4}, anchors: {seat: {x: 0.5, y: 0}}};
  assert.deepEqual(contactPoint(prop, undefined, 'seat'), {x: 0.5, y: 0.3});
  const rect = {x: 0, y: 0, w: 400, h: 600};
  assert.deepEqual(anchorShift({rig, anchors: {seat: {x: 200, y: 400}}, rect, name: 'seat', point: {x: 250, y: 420}}), {x: 50, y: 20});
  assert.throws(() => anchorShift({rig, anchors: {}, rect, name: 'seat', point: {x: 0, y: 0}}), /no anchor/);
});

test('unknown actions and missing props are refused', () => {
  const doc = {sets: [{id: 'cafe', props: [{id: 'cup'}]}], timeline: {scenes: [{id: 's', setId: 'cafe', actions: [{type: 'fly', actorId: 'a'}, {type: 'give', actorId: 'a', propId: 'mug'}]}]}};
  assert.match(castProblems(doc).map((p) => p.message).join(';'), /unknown action "fly".*needs targetId/);
  assert.match(sceneryProblems(doc)[0].message, /no prop "mug"/);
});
