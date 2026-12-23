// A whole story as data: the spec validates and poses with the general runtime. Text only; nothing is made.
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {test} from 'node:test';
import {importRig, parseRig} from '../engine/rig-import.mjs';
import {validateRig} from '../engine/rig.mjs';
import {actorState, carriedState, solvePose} from '../engine/rig-pose.mjs';
import {validateDocument} from '../engine/schema.mjs';
import {sliceScene} from '../src/timeline/plan.ts';
import child from '../src/characters/rigs/child.json' with {type: 'json'};

const spec = JSON.parse(readFileSync(new URL('../examples/second-draft/spec.json', import.meta.url)));

test('the child rig is valid and poses', () => {
  assert.deepEqual(validateRig(child), []);
  assert.equal(child.style, 'child');
  const state = actorState({scene: {id: 's', duration: 5}, actorId: 'kid', t: 1});
  assert.ok(solvePose(child, state).anchors.head.y > 150);
});

test('rig import takes plain data within limits and nothing else', () => {
  const text = JSON.stringify(child);
  assert.equal(importRig({}, text).characters[0].id, 'child');
  assert.throws(() => importRig({characters: [child]}, text), /already has/);
  assert.equal(importRig({characters: [child]}, text, {replace: true}).characters.length, 1);
  assert.throws(() => importRig({}, JSON.stringify({...child, license: ''})), /licence/);
  assert.throws(() => parseRig('{"__proto__": {}}'), /may not use/);
  assert.throws(() => parseRig('['.repeat(5000) + ']'.repeat(5000)), /nested|JSON/);
  assert.throws(() => parseRig(' '.repeat(600 * 1024)), /at most/);
  assert.throws(() => parseRig('<svg/>'), /not valid JSON/);
  assert.throws(() => parseRig('{"rigVersion": 1}'), /invalid/);
  const sheet = {...child, atlases: [{id: 'a', assetId: 'art', width: 10, height: 10, sprites: {}}]};
  assert.throws(() => importRig({}, JSON.stringify(sheet)), /import the image/);
});

test('the story spec is a valid three-minute project with three voices', () => {
  assert.deepEqual(validateDocument(spec), []);
  assert.equal(spec.timeline.scenes.reduce((n, s) => n + s.duration, 0), 180);
  assert.equal(new Set(spec.cast.map((m) => m.voiceId)).size, 3);
});

test('its people pose, stay put across the cutaway and listen', () => {
  const {scenes} = spec.timeline;
  const carry = carriedState(scenes, 'talk');
  assert.equal(carry.actors.maya.sit, 1);
  assert.equal(carry.actors.maya.anchor.propId, 'chair');
  assert.deepEqual(carry.props.cup, {x: 0.4, y: 0.67});
  for (const scene of scenes) {
    const lines = scene.narration.map((n) => ({start: n.at, end: n.at + n.seconds, speakerId: n.speakerId}));
    for (const layer of scene.layers) {
      const rig = spec.characters.find((r) => r.id === layer.actorId);
      for (let t = 0; t < scene.duration; t += 2.5) {
        const state = actorState({scene, actorId: layer.actorId, t, lines, carry: carriedState(scenes, scene.id), look: () => ({x: 500, y: 300})});
        assert.equal(state.mouth.viseme, 'rest');
        assert.ok(solvePose(rig, state).parts.every((p) => p.matrix.every(Number.isFinite)));
      }
    }
    assert.ok(sliceScene(spec, scene.id).frames > 0);
  }
});

test('no code is written for this story', () => {
  const files = (dir) => readdirSync(dir, {withFileTypes: true}).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
  for (const file of [...files('engine'), ...files('src')]) assert.doesNotMatch(readFileSync(file, 'utf8'), /\b(maya|devon)\b|second.draft/i, file);
});
