// The continuity bible against cast, sets, scenes and storyboard, through the engine and its clients. No media is made.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {run} from '../engine/cli.mjs';
import {checkContinuity} from '../engine/continuity.mjs';
import {createEngine} from '../engine/index.mjs';
import {render} from '../engine/render/index.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const scene = (id, extra = {}) => ({id, duration: 2, layers: [], narration: [], ...extra});
const story = () => {
  const doc = emptyDocument();
  doc.cast = [{id: 'pip', name: 'Pip', voiceId: 'af_sky'}];
  doc.sets = [{id: 'yard', name: 'Yard'}];
  doc.timeline.scenes = [
    scene('a', {setId: 'yard', narration: [{id: 'n1', text: 'DrishyaForge grows.', speakerId: 'pip', voice: 'af_sky'}]}),
    scene('b', {setId: 'yard'}), scene('c'),
  ];
  return doc;
};
const codes = (doc, severity = 'error') => checkContinuity(doc).problems.filter((p) => p.severity === severity).map((p) => p.code).sort();

test('a project that keeps its bible has no problems; an empty one reports none', () => {
  assert.deepEqual(checkContinuity(emptyDocument()), {state: 'none', problems: []});
  const doc = story();
  doc.continuity = {
    cast: [{id: 'pip', name: 'Pip', voiceId: 'af_sky'}], sets: [{id: 'yard', sceneIds: ['a', 'b']}],
    terms: [{term: 'DrishyaForge', avoid: ['Drishya Forge', 'Forge']}], chapters: [{title: 'One', sceneIds: ['a', 'b']}, {title: 'Two', sceneIds: ['c']}],
  };
  assert.deepEqual(checkContinuity(doc), {state: 'ok', problems: []});
});

test('each kind of contradiction is named', () => {
  const doc = story();
  doc.continuity = {
    cast: [{id: 'pip', voiceId: 'am_puck'}, {id: 'moss'}],
    wardrobe: [{castId: 'pip', name: 'raincoat', sceneIds: ['a', 'zz']}],
    sets: [{id: 'yard', sceneIds: ['c']}, {id: 'attic'}],
    terms: [{term: 'DrishyaForge', avoid: ['grows']}],
    chapters: [{title: '', sceneIds: ['c', 'a']}],
  };
  assert.deepEqual(codes(doc), ['BAD_ENTRY', 'CAST_CHANGED', 'CAST_UNKNOWN', 'CHAPTER_ORDER', 'SCENE_UNKNOWN', 'SET_MISMATCH', 'SET_UNKNOWN', 'TERM_VARIANT', 'VOICE_MISMATCH', 'WARDROBE_MISMATCH']);
  assert.deepEqual(codes(doc, 'warning'), ['CHAPTER_MISSING']);
});

test('the storyboard must still match the scenes and cast', () => {
  const doc = story();
  doc.storyboard = [
    {sceneId: 'a', text: 'x', turns: [{speaker: 'Moss', speakerId: 'moss', text: 'Hi'}], shots: [{id: 's', assetId: 'gone'}]},
    {sceneId: 'removed', text: 'y'},
  ];
  assert.deepEqual(codes(doc), ['CAST_UNKNOWN', 'SCENE_UNKNOWN', 'SHOT_ASSET_UNKNOWN']);
  assert.ok(codes(doc, 'warning').includes('SCENE_NOT_BOARDED'));
});

test('errors block a final render in the engine, the renderer and the command line shows them', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-continuity-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const engine = createEngine({dir, deps: {startWorker: () => {}}});
  const {id} = engine.createProject({name: 'c'});
  engine.applyEdit(id, [{op: 'addScene', scene: scene('a')}, {op: 'setContinuity', continuity: {chapters: [{title: 'One', sceneIds: ['missing']}]}}]);
  const report = await run(['continuity', id], engine);
  assert.equal(report.state, 'errors');
  assert.equal(report.revision, 2);
  engine.approve(id, {revision: 2, kind: 'preview', by: 'Asha'});
  assert.throws(() => engine.requestRender(id, {quality: 'final'}), {code: 'CONTINUITY_ERROR'});
  assert.equal(engine.requestRender(id, {quality: 'preview'}).state, 'queued'); // a preview is for finding these
  const doc = engine.getProject(id).doc;
  await assert.rejects(render({projectDir: engine.projectDir(id), doc, formats: ['landscape'], quality: 'final', outDir: path.join(dir, 'out')}, {engineHash: () => 'e'}), {code: 'CONTINUITY_ERROR'});
});
