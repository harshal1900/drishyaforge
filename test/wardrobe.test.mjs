// Outfits that change by scene: drawing data, operations and continuity. Nothing is rendered.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {checkContinuity} from '../engine/continuity.mjs';
import {createEngine} from '../engine/index.mjs';
import {outfitIn, resolveActor, validateRig} from '../engine/rig.mjs';
import {source} from '../engine/ts.mjs';

const rig = JSON.parse(readFileSync(new URL('../src/characters/rigs/adult.json', import.meta.url), 'utf8'));
const part = rig.parts.find((p) => p.shapes?.length);
const coat = {palette: {main: '#112233'}, parts: {[part.id]: {shapes: [{kind: 'rect', x: 0, y: 0, w: 5, h: 5, fill: '$main'}]}}};
const bare = {parts: {[part.id]: {hidden: true}}};
const dressedRig = {...rig, wardrobe: {...rig.wardrobe, coat, bare}};
const cast = [{id: 'maya', name: 'Maya', rig: rig.id, wardrobe: ['evening']}];
const scene = (id, extra = {}) => ({id, duration: 3, setId: 'room', layers: [{id: `c-${id}`, type: 'character', actorId: 'maya'}], narration: [], ...extra});

test('an outfit can redraw or hide parts without moving a joint; plain colour outfits still work', () => {
  assert.deepEqual(validateRig(dressedRig), []);
  const doc = {cast, characters: [dressedRig]};
  const usual = resolveActor(doc, 'maya', scene('a'));
  assert.equal(usual.palette.main, rig.wardrobe.evening.main);
  assert.equal(usual.rig, dressedRig);
  const changed = resolveActor(doc, 'maya', scene('b', {wardrobe: {maya: 'coat'}}));
  const drawn = changed.rig.parts.find((p) => p.id === part.id);
  assert.deepEqual([changed.outfit, changed.palette.main, drawn.shapes.length, drawn.at, drawn.parent], ['coat', '#112233', 1, part.at, part.parent]);
  const hidden = resolveActor(doc, 'maya', scene('b', {wardrobe: {maya: 'bare'}})).rig.parts.find((p) => p.id === part.id);
  assert.equal(hidden.shapes, undefined);
  assert.equal(part.shapes.length > 0, true, 'the rig itself is not changed');
  assert.equal(outfitIn(doc, {}, 'maya'), 'evening');
  assert.ok(validateRig({...rig, wardrobe: {x: {parts: {nobody: {hidden: true}}}}}).length);
});

test('the operation, validation and continuity follow the scene outfit', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-wear-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const engine = createEngine({dir});
  const {id} = engine.createProject({name: 'W'});
  engine.applyEdit(id, [{op: 'setCharacters', characters: [dressedRig]}, {op: 'setCast', cast},
    {op: 'setSets', sets: [{id: 'room', name: 'Room'}]}, {op: 'addScene', scene: scene('a')}, {op: 'addScene', scene: scene('b')}]);
  engine.applyEdit(id, [{op: 'setWardrobe', sceneId: 'b', castId: 'maya', name: 'coat'}]);
  let {doc} = engine.getProject(id);
  assert.deepEqual(doc.timeline.scenes[1].wardrobe, {maya: 'coat'});
  assert.ok(checkContinuity(doc).problems.some((p) => p.code === 'OUTFIT_CHANGES' && p.severity === 'warning'));
  assert.throws(() => engine.applyEdit(id, [{op: 'setWardrobe', sceneId: 'b', castId: 'maya', name: 'armour'}]), /armour/);
  assert.throws(() => engine.applyEdit(id, [{op: 'setWardrobe', sceneId: 'b', castId: 'nobody', name: 'coat'}]), /not in the cast/);

  engine.applyEdit(id, [{op: 'setContinuity', continuity: {wardrobe: [{castId: 'maya', name: 'coat', sceneIds: ['b']}]}}]);
  ({doc} = engine.getProject(id));
  assert.deepEqual(checkContinuity(doc).problems.filter((p) => p.code.startsWith('OUTFIT') || p.code.startsWith('WARDROBE')), []);
  const {sliceScene} = await source('timeline/plan.ts');
  assert.deepEqual(sliceScene(doc, 'b').doc.timeline.scenes[0].wardrobe, {maya: 'coat'});
  engine.applyEdit(id, [{op: 'setWardrobe', sceneId: 'b', castId: 'maya', name: null}]);
  ({doc} = engine.getProject(id));
  assert.equal(doc.timeline.scenes[1].wardrobe, undefined);
  assert.ok(checkContinuity(doc).problems.some((p) => p.code === 'WARDROBE_MISMATCH'));

  assert.throws(() => engine.applyEdit(id, [{op: 'addScene', scene: {id: 'p', duration: 3, layers: [{id: 'c', type: 'character', actorId: 'pip'}], wardrobe: {pip: 'coat'}}}]));
});
