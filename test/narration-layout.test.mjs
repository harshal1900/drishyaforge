// Scene layout around measured narration. Plain documents only; no media is made.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {layoutNarration} from '../engine/narration-layout.mjs';

const doc = (scenes, narration = {}) => ({brief: {narration}, assets: [{id: 'v', kind: 'video', duration: 6}], timeline: {fps: 30, scenes}});
const line = (id, seconds, extra = {}) => ({id, text: 'some words', assetId: 'x', seconds, ...extra});

test('a scene grows to hold its lines and pauses, and nothing is shortened', () => {
  const input = doc([
    {id: 'a', duration: 3, layers: [{id: 't', type: 'title', at: 0, duration: 3}], narration: [line('one', 2.5, {pauseAfter: 0.5}), line('two', 2, {pauseAfter: 0.25})]},
    {id: 'b', duration: 9, narration: [line('three', 1)]},
  ]);
  const {doc: out, warnings, proposal} = layoutNarration(input);
  const [a, b] = out.timeline.scenes;
  assert.equal(a.duration, 5.267);
  assert.equal(a.layers[0].duration, 5.267);
  assert.equal(b.duration, 9);
  assert.equal(input.timeline.scenes[0].duration, 3, 'the original is untouched');
  assert.deepEqual(warnings.map((w) => w.code), ['NARRATION_OVERRUN']);
  assert.equal(proposal, null);
});

test('an early start time is pushed back instead of overlapping, and extended video is reported', () => {
  const {doc: out, warnings} = layoutNarration(doc([{id: 'a', duration: 4, layers: [{id: 'c', type: 'video', assetId: 'v'}], narration: [line('one', 4), line('two', 3, {at: 1})]}]));
  assert.equal(out.timeline.scenes[0].narration[1].at, 4);
  assert.equal(out.timeline.scenes[0].duration, 7);
  assert.deepEqual(warnings.map((w) => w.code), ['NARRATION_MOVED', 'NARRATION_OVERRUN', 'VIDEO_EXTENDED']);
  assert.match(warnings[2].message, /past its end/);
});

test('a hard limit gets a proposal; speech is not cut', () => {
  const {doc: out, proposal, warnings} = layoutNarration(doc([{id: 'a', duration: 5, narration: [line('one', 12, {pauseAfter: 1})]}], {hardTargetSeconds: 10}));
  assert.equal(out.timeline.scenes[0].duration, 13);
  assert.equal(out.timeline.scenes[0].narration[0].seconds, 12);
  assert.equal(proposal.overBySeconds, 3);
  assert.equal(proposal.removePauseSeconds, 1);
  assert.equal(proposal.speedFactor, 1.2);
  assert.ok(proposal.cutCharacters > 0);
  assert.equal(warnings.at(-1).code, 'DURATION_TARGET_EXCEEDED');
});

test('unrecorded lines only warn', () => {
  const {doc: out, warnings} = layoutNarration(doc([{id: 'a', duration: 1, narration: [{id: 'n', text: 'x'.repeat(90)}]}]));
  assert.equal(out.timeline.scenes[0].duration, 1);
  assert.equal(warnings[0].code, 'NARRATION_ESTIMATE_OVERRUN');
});
