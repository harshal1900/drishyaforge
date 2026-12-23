// Data only: no media is read or made.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {approveStoryboard, storyboardState} from '../engine/editorial-approval.mjs';
import {proposeRevision, resolveTarget, summarizeRevision} from '../engine/editorial-revision.mjs';
import {applyOps, CLIENT_OPERATIONS} from '../engine/ops.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const make = () => {
  const doc = emptyDocument({narration: {mode: 'tts'}});
  doc.timeline.scenes = [
    {id: 'a', duration: 4, layers: [{id: 'l1', type: 'title', text: 'Morning bread'}], narration: [{id: 'n1', text: 'We start before sunrise.'}]},
    {id: 'b', duration: 6, layers: [{id: 'l2', type: 'text', text: 'Proofing'}], narration: [{id: 'n2', text: 'The dough rests slowly.'}]},
  ];
  return doc;
};

test('targets resolve by number, time and words, and ambiguity asks', () => {
  const doc = make();
  assert.equal(resolveTarget(doc, {scene: 2}).sceneId, 'b');
  assert.equal(resolveTarget(doc, {time: '0:05'}).sceneId, 'b');
  assert.equal(resolveTarget(doc, {text: 'before sunrise'}).sceneId, 'a');
  assert.ok(resolveTarget(doc, {text: 'the'}).question ?? resolveTarget(doc, {text: 'zebra'}).question);
  assert.ok(resolveTarget(doc, {time: 99}).question);
  doc.transcripts = {v: {segments: [{start: 2, end: 3, text: 'knead it', words: [{text: 'Knead', start: 2, end: 2.4}, {text: 'it', start: 2.4, end: 3}]}]}};
  doc.timeline.scenes[1].layers.push({id: 'v1', type: 'video', assetId: 'v', in: 1});
  assert.deepEqual(resolveTarget(doc, {text: 'knead it'}), {sceneId: 'b', index: 1, time: 5});
});

test('a follow-up naming spoken words changes only that scene and applies nothing', async () => {
  const doc = make();
  const before = JSON.stringify(doc);
  const result = await proposeRevision({project: {doc, revision: 3}, request: 'make the part where I say "dough rests" 8 seconds', env: {}});
  assert.equal(result.baseRevision, 3);
  assert.equal(result.target.sceneId, 'b');
  assert.deepEqual(result.affects.scenes, ['b']);
  assert.deepEqual(result.affects.unchanged, ['a']);
  assert.match(result.diff.join(), /6s to 8s/);
  assert.equal(JSON.stringify(doc), before);
  const split = await proposeRevision({project: {doc, revision: 3}, request: 'split at 0:07', env: {}});
  assert.deepEqual(split.ops, [{op: 'splitScene', sceneId: 'b', at: 3}]);
});

test('changed generated narration is costed, and unsafe operations are refused', () => {
  const doc = make();
  const summary = summarizeRevision(doc, [{op: 'updateNarration', sceneId: 'b', lineId: 'n2', changes: {text: 'It rests.'}}], {targetSceneId: 'a'});
  assert.deepEqual(summary.cost.revoice, ['n2']);
  assert.deepEqual(summary.affects.outsideTarget, ['b']);
  assert.throws(() => summarizeRevision(doc, [{op: 'addAsset', asset: {}}]));
});

test('only a person approves a storyboard, and an edit leaves the approval behind', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'df-board-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const doc = make();
  const {hash, state} = storyboardState(dir, doc);
  assert.equal(state, 'draft');
  assert.ok(!CLIENT_OPERATIONS.some((op) => /approv/i.test(op)));
  assert.throws(() => approveStoryboard(dir, doc, {by: 'Asha', hash}), /confirm/);
  assert.throws(() => approveStoryboard(dir, doc, {by: 'Asha', confirm: true, hash: 'other'}), /changed/);
  approveStoryboard(dir, doc, {by: 'Asha', confirm: true, hash});
  assert.equal(storyboardState(dir, doc).state, 'approved');
  assert.equal(storyboardState(dir, applyOps(doc, [{op: 'removeScene', sceneId: 'a'}])).state, 'stale');
  // Another place or another look for a character is another picture.
  for (const ops of [[{op: 'setSets', sets: [{id: 'room', name: 'Room'}]}], [{op: 'setCast', cast: [{id: 'sam', name: 'Sam', rig: 'pip'}]}], [{op: 'updateScene', sceneId: 'a', changes: {camera: {shot: 'close'}}}]]) {
    assert.equal(storyboardState(dir, applyOps(doc, ops)).state, 'stale', ops[0].op);
  }
});
