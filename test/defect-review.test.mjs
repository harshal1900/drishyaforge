// Regressions for defects found in the pre-release review.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {run} from '../engine/cli.mjs';
import {readPresentation} from '../engine/intake-slides.mjs';
import {applyOps} from '../engine/ops.mjs';
import {cameraAt, carriedState, persistentState, sceneActions} from '../engine/rig-pose.mjs';
import {emptyDocument} from '../engine/schema.mjs';
import {textExport} from '../engine/text-export.mjs';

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

test('exported captions are timed from the recording, as the video is', () => {
  const doc = emptyDocument();
  doc.assets.push({id: 'take', kind: 'audio', file: 'sources/a.wav', duration: 6});
  const project = {doc: applyOps(doc, [{op: 'addScene', scene: {id: 's1', duration: 2, narration: [{id: 'n1', text: 'Short words.', assetId: 'take'}]}}])};
  assert.match(textExport(project, 'captions.srt'), /--> 00:00:06,000/);
});

test('a PDF whose page and content lists are separate objects is read', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-pdf-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const content = 'BT (Quarterly plan) Tj ET';
  writeFileSync(path.join(dir, 'a.pdf'), ['%PDF-1.4', '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj', '2 0 obj << /Type /Pages /Kids 3 0 R >> endobj',
    '3 0 obj [4 0 R] endobj', '4 0 obj << /Type /Page /Contents 5 0 R >> endobj', '5 0 obj [6 0 R] endobj',
    `6 0 obj << /Length ${content.length} >>\nstream\n${content}\nendstream endobj`, ''].join('\n'));
  const {slides} = await readPresentation(path.join(dir, 'a.pdf'));
  assert.equal(slides[0].title, 'Quarterly plan');
});

test('the command line duplicates under a given name and can record a publish approval', async (t) => {
  const tty = process.stdin.isTTY;
  process.stdin.isTTY = true; // stands in for a person's terminal; only a fake engine is behind it
  t.after(() => { process.stdin.isTTY = tty; });
  const calls = [];
  const engine = {
    duplicateProject: (...args) => calls.push(args),
    getProject: () => ({revision: 3, hash: 'h'}),
    listJobs: () => [{state: 'done', quality: 'final', hash: 'h'}],
    approve: (id, input) => input.kind,
  };
  await run(['duplicate', 'p1', 'Second cut'], engine);
  assert.deepEqual(calls, [['p1', 'Second cut']]);
  assert.equal(await run(['approve', 'p1', 'publish', 'A', 'Person'], engine), 'publish');
  await assert.rejects(run(['approve', 'p1', 'preview', 'A'], engine), {code: 'NOTHING_TO_APPROVE'});
});

test('shortening a scene does not fail because of an action near its end', () => {
  const short = applyOps(directed(), [{op: 'updateScene', sceneId: 's1', changes: {duration: 5}}]);
  assert.deepEqual(short.timeline.scenes[0].actions.map((a) => a.type), ['walk', 'expression']);
});

test('jump cuts and speed ramps carry the direction with the picture', () => {
  const doc = emptyDocument();
  doc.assets.push({id: 'v1', kind: 'video', file: 'sources/a.mp4', duration: 30, width: 1920, height: 1080, hasAudio: true});
  const made = applyOps(doc, [{op: 'addScene', scene: {id: 's1', duration: 6, layers: [{id: 'l1', type: 'video', assetId: 'v1'}],
    actions: [{type: 'expression', actorId: 'ada', at: 5, expression: 'happy'}], camera: {shot: 'wide', track: [{t: 5, shot: 'close', cut: true}]}}}]);
  const cut = applyOps(made, [{op: 'cutSourceRanges', sceneId: 's1', layerId: 'l1', ranges: [{from: 1, to: 3}]}]);
  const [first, second] = cut.timeline.scenes;
  assert.deepEqual([first.actions, second.actions[0].at, second.camera.track.at(-1).t], [[], 2, 2]);
  const ramped = applyOps(made, [{op: 'speedRamp', sceneId: 's1', from: 2, to: 2}]).timeline.scenes[0];
  assert.deepEqual([ramped.duration, ramped.actions[0].at, ramped.camera.track[0].t], [3, 2.5, 2.5]);
});
