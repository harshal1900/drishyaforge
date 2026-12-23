// Editor context, the offline planner's selection-aware requests and the editing operations. Pure documents only.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {editorContext, planRequest} from '../engine/brain/index.mjs';
import {applyOps} from '../engine/ops.mjs';
import {emptyDocument} from '../engine/schema.mjs';
import {totalSeconds} from '../engine/timing.mjs';
import {fadeGain, itemGain} from '../src/timeline/audio.ts';
import {captionBand, captionScale, layerBox} from '../src/timeline/layout.ts';
import {sliceScene} from '../src/timeline/plan.ts';

const project = () => {
  const doc = emptyDocument();
  doc.brief.narration.mode = 'tts';
  doc.assets = [
    {id: 'clip', kind: 'video', file: 'sources/c.mp4', duration: 30, hasAudio: true},
    {id: 'other', kind: 'video', file: 'sources/o.mp4', duration: 4},
    {id: 'mark', kind: 'image', file: 'sources/m.png', name: 'logo.png'},
    {id: 'song', kind: 'audio', file: 'sources/s.wav'},
    {id: 'tune', kind: 'audio', file: 'sources/t.wav'},
  ];
  doc.timeline.scenes = [1, 2, 3].map((n) => ({
    id: `s${n}`, duration: 4,
    layers: [{id: `v${n}`, type: 'video', assetId: 'clip', in: 2}, {id: `t${n}`, type: 'title', text: `Title ${n}`}],
    narration: [{id: `n${n}`, text: `Line ${n}`}],
  }));
  doc.audio.music = [{id: 'm1', assetId: 'song', start: 0, gainDb: -18, loop: true}];
  return doc;
};
const ask = async (request, context, doc = project()) => {
  const plan = await planRequest({project: {doc}, request, context, env: {}});
  return {...plan, next: plan.ops.length ? applyOps(doc, plan.ops) : doc};
};

test('the first and last seconds can be removed without touching the source', async () => {
  const {next} = await ask('remove the first five seconds');
  assert.equal(totalSeconds(next), 7);
  assert.deepEqual(next.timeline.scenes.map((s) => s.id), ['s2', 's3']);
  assert.equal(next.timeline.scenes[0].duration, 3);
  assert.equal(next.timeline.scenes[0].layers[0].in, 3);
  assert.equal(totalSeconds((await ask('cut the last 2 seconds')).next), 10);
  assert.ok((await ask('remove the first 60 seconds')).questions.length);
});

test('selection decides what "selected" means, and nothing selected is a question', async () => {
  const bigger = await ask('make the selected caption bigger', {selection: {layerId: 't2'}});
  assert.equal(bigger.next.timeline.scenes[1].layers[1].scale, 1.25);
  const captions = await ask('make the selected caption bigger', {selection: {narrationId: 'n2'}});
  assert.equal(captions.next.brief.captions.size, 1.25);
  assert.equal((await ask('make the selected caption bigger')).ops.length, 0);
  assert.ok((await ask('delete the selected scene')).questions.length);
  assert.deepEqual((await ask('delete the selected scene', {selection: {sceneId: 's2'}})).next.timeline.scenes.map((s) => s.id), ['s1', 's3']);
  const split = await ask('split here', {playheadSeconds: 5.5});
  assert.equal(split.next.timeline.scenes[1].duration, 1.5);
});

test('a request about something else does not delete or silence the selection', async () => {
  const selection = {layerId: 't1', narrationId: 'n1'};
  assert.ok(!(await ask('remove this transition', {selection})).ops.some((o) => o.op === 'removeLayer'));
  assert.deepEqual((await ask('remove the selected layer', {selection})).ops, [{op: 'removeLayer', sceneId: 's1', layerId: 't1'}]);
  assert.deepEqual((await ask('mute the selected narration line', {selection})).ops, [{op: 'updateNarration', sceneId: 's1', lineId: 'n1', changes: {muted: true}}]);
  assert.equal((await ask('mute the music')).next.audio.music[0].muted, true);
});

test('a logo scene, a new shape, a tone and new music are ordinary operations', async () => {
  const logo = await ask('add a logo at the end');
  assert.equal(logo.next.timeline.scenes.at(-1).layers[0].assetId, 'mark');
  assert.deepEqual((await ask('make this a vertical reel')).next.brief.formats, ['vertical']);
  assert.deepEqual((await ask('make this vertical', undefined, emptyDocument())).next.brief.formats, ['vertical']);
  const excited = await ask('make the narration more excited');
  assert.equal(excited.next.brief.narration.delivery, 'excited');
  assert.match(excited.explanation, /cannot perform/);
  const music = await ask('replace the background music');
  assert.equal(music.next.audio.music[0].assetId, 'tune');
  assert.equal(music.next.audio.music[0].gainDb, -18);
  const intro = await ask('make the introduction more cinematic');
  assert.equal(intro.next.brief.style, 'restrained');
  assert.equal(intro.next.timeline.scenes[0].transitionIn.type, 'fade');
  assert.equal(intro.next.timeline.scenes[1].layers[0].colorGrade, undefined);
});

test('replacing a scene needs something to put there', async () => {
  assert.equal((await ask('replace the selected scene', {selection: {sceneId: 's1'}})).ops.length, 0);
  const replaced = await ask('replace the selected scene', {selection: {sceneId: 's1', assetId: 'other'}});
  assert.equal(replaced.next.timeline.scenes[0].layers[0].assetId, 'other');
  assert.equal(replaced.next.timeline.scenes[0].layers[0].in, undefined);
});

test('history lets a request be repeated, and context is checked', async () => {
  const again = await ask('do that again', {history: ['make scene 1 shorter']});
  assert.equal(again.next.timeline.scenes[0].duration, 3);
  for (const bad of [{extra: 1}, {selection: {sceneId: '../x'}}, {playheadSeconds: -1}, {history: [1]}]) assert.throws(() => editorContext(bad), {code: 'BAD_REQUEST'});
  assert.equal(editorContext({}), undefined);
});

test('duplicate, trim, narration and transcript operations', () => {
  const doc = project();
  doc.transcripts = {clip: {segments: [{start: 0, end: 2, text: 'old', words: [{start: 0, end: 2, text: 'old'}]}]}};
  const next = applyOps(doc, [
    {op: 'duplicateScene', sceneId: 's1'},
    {op: 'duplicateLayer', sceneId: 's2', layerId: 't2', toSceneId: 's3'},
    {op: 'trimScene', sceneId: 's3', from: 1, to: 3, allowRemoval: true},
    {op: 'updateNarration', sceneId: 's2', lineId: 'n2', changes: {muted: true}},
    {op: 'updateTranscriptSegment', assetId: 'clip', index: 0, changes: {text: 'new'}},
  ]);
  assert.equal(next.timeline.scenes.length, 4);
  assert.equal(next.timeline.scenes[1].id, 's1-2');
  assert.equal(next.timeline.scenes[3].layers.length, 3);
  assert.equal(next.timeline.scenes[3].duration, 2);
  assert.equal(next.timeline.scenes[3].layers[0].in, 3);
  assert.deepEqual(next.transcripts.clip.segments[0], {start: 0, end: 2, text: 'new'});
  assert.throws(() => applyOps(doc, [{op: 'trimScene', sceneId: 's1', from: 3, to: 9}]), {code: 'OP_INVALID'});
  assert.throws(() => applyOps(doc, [{op: 'updateLayer', sceneId: 's1', layerId: 't1', changes: {rotation: 999}}]), {code: 'VALIDATION_FAILED'});
});

test('the renderer honours caption size, fades and mute', () => {
  const size = {width: 1080, height: 1920};
  assert.ok(captionBand('vertical', size, 2).h > captionBand('vertical', size).h);
  assert.equal(captionScale(9), 2);
  const box = layerBox({id: 't', type: 'title'}, 'vertical', size, 2);
  assert.ok(box.y + box.h <= captionBand('vertical', size, 2).y);
  assert.equal(fadeGain(0, 4, 1, 0), 0);
  assert.equal(fadeGain(2, 4, 1, 1), 1);
  assert.equal(fadeGain(4, 4, 0, 1), 0);
  assert.equal(itemGain(1, {id: 'm', assetId: 'song', muted: true}, 10), 0);
  const doc = project();
  const faded = applyOps(doc, [{op: 'updateLayer', sceneId: 's1', layerId: 'v1', changes: {fadeIn: 1}}]);
  assert.deepEqual(sliceScene(faded, 's1'), sliceScene(doc, 's1')); // sound does not redraw a picture
});

test('a person can correct an asset\'s rights; it is not an operation', async () => {
  const {CLIENT_OPERATIONS} = await import('../engine/ops.mjs');
  assert.ok(!CLIENT_OPERATIONS.some((o) => /rights/i.test(o)));
  const {createEngine} = await import('../engine/index.mjs');
  const {mkdtempSync, rmSync, writeFileSync} = await import('node:fs');
  const {tmpdir} = await import('node:os');
  const dir = mkdtempSync(`${tmpdir()}/df-rights-`);
  try {
    const engine = createEngine({dir: `${dir}/p`, deps: {inspect: async () => ({kind: 'image', width: 1, height: 1})}});
    const {id} = engine.createProject({name: 'r'});
    writeFileSync(`${dir}/a.png`, 'mock');
    const {asset, project} = await engine.importAsset(id, `${dir}/a.png`, {rights: {status: 'unverified', provider: 'p', limitations: ['no resale']}});
    assert.throws(() => engine.setAssetRights(id, asset.id, {status: 'licensed'}, {baseRevision: 1}), /revision/);
    const next = engine.setAssetRights(id, asset.id, {status: 'licensed', license: 'CUSTOM', author: 'A'}, {baseRevision: project.revision});
    const {rights} = next.doc.assets[0];
    assert.deepEqual([rights.status, rights.creator, rights.provider, rights.limitations, rights.declaredBy], ['licensed', 'A', 'p', ['no resale'], 'person']);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
