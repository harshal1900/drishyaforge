// Data only: no media is read or made.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planRequest} from '../engine/brain/index.mjs';
import {planStoryboard} from '../engine/editorial-storyboard.mjs';
import {applyOps} from '../engine/ops.mjs';
import {emptyDocument} from '../engine/schema.mjs';

test('one long line becomes several shots and missing pictures are requested', () => {
  const doc = emptyDocument();
  const plan = planStoryboard(doc, {script: 'Our bakery starts long before sunrise, mixing flour, water and patience into every loaf you will take home today with you.\nVisit us.', formats: ['vertical']});
  const [first] = applyOps(doc, plan.ops).timeline.scenes;
  assert.ok(first.camera.track.length > 1);
  assert.equal(plan.storyboard[0].shots.length, first.camera.track.length);
  assert.ok(plan.missing.length >= 2);
  assert.ok(first.layers.every((l) => !['image', 'video'].includes(l.type)));
  assert.ok(!plan.choices.some((c) => c.key === 'formats'));
  assert.ok(plan.choices.some((c) => c.key === 'narration'));
});

test('dialogue turns share a scene; sound and picture direction stay separate and unspoken', () => {
  const doc = emptyDocument({narration: {mode: 'tts'}});
  doc.cast = [{id: 'asha', name: 'Asha', voiceId: 'v_a'}, {id: 'bo', name: 'Bo'}];
  doc.assets = [{id: 'kitchen', kind: 'image', file: 'sources/k.png'}];
  const plan = planStoryboard(doc, {script: '[sound: kettle whistling] [shot: close]\nAsha: Is the dough ready yet?\nBo: Give it ten more minutes.\n\nAsha: Fine, I will wait.'});
  const scenes = applyOps(doc, plan.ops).timeline.scenes;
  assert.equal(scenes.length, 2);
  assert.deepEqual(scenes[0].narration.map((n) => n.speakerId), ['asha', 'bo']);
  assert.equal(scenes[0].narration[0].voice, 'v_a');
  assert.ok(scenes[0].narration[1].at > 0);
  assert.equal(scenes[0].camera.shot, 'close');
  assert.ok(!JSON.stringify(scenes).includes('kettle'));
  assert.deepEqual(plan.cues.filter((c) => c.kind === 'sound').map((c) => c.text), ['kettle whistling']);
  assert.deepEqual(plan.cues.map((c) => c.time), [...plan.cues.map((c) => c.time)].sort((a, b) => a - b));
});

test('a topic alone gets a request for the words, and the planner returns the storyboard', async () => {
  assert.equal(planStoryboard(emptyDocument(), {topic: 'bees'}).ops.length, 0);
  const result = await planRequest({project: {doc: emptyDocument()}, request: 'make a new video, script:\nBees carry pollen between flowers.\nPlant something for them today.', env: {}});
  assert.equal(result.storyboard.length, 2);
  assert.ok(result.cues.length >= 4);
});
