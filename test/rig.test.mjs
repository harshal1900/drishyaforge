// Rig format, hostile input and cast resolution. Data only.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {castProblems, resolveActor, validateRig} from '../engine/rig.mjs';
import example from '../src/characters/rigs/adult.json' with {type: 'json'};

const clone = (fn) => { const rig = structuredClone(example); fn(rig); return rig; };
const bad = (fn, match) => assert.match(validateRig(clone(fn)).map((p) => `${p.path} ${p.message}`).join('\n'), match);

test('the example rig is valid', () => assert.deepEqual(validateRig(example), []));

test('hostile rigs are rejected', () => {
  bad((r) => { r.parts[1].shapes[0].fill = 'url(https://evil.test/x.svg#a)'; }, /hex colour/);
  bad((r) => { r.parts[1].shapes.push({kind: 'path', d: 'M0 0"/><script>'}); }, /path commands/);
  bad((r) => { r.parts[1].shapes.push({kind: 'foreignObject', x: 0, y: 0, w: 1, h: 1}); }, /kind/);
  bad((r) => { r.parts[1].onload = 'alert(1)'; }, /not a rig field/);
  bad((r) => { r.script = 'x.js'; }, /not a rig field/);
  bad((r) => { r.atlases = [{id: 'a', assetId: '../../etc/passwd', width: 10, height: 10, sprites: {}}]; }, /imported image asset/);
  bad((r) => { r.atlases = [{id: 'a', assetId: 'art', width: 10, height: 10, sprites: {s: {x: 5, y: 0, w: 10, h: 10}}}]; }, /outside its atlas/);
  bad((r) => { r.parts[0].parent = r.parts[0].id; }, /earlier part/);
  bad((r) => { r.parts[0].at = {x: Infinity, y: 0}; }, /number/);
  bad((r) => { r.palette.main = 'javascript:1'; }, /hex colour/);
  bad((r) => { r.parts = Array.from({length: 500}, (_, i) => ({id: `p${i}`})); }, /at most/);
  bad((r) => { r.anchors.x = {part: 'nope', x: 0, y: 0}; }, /unknown part/);
  for (const junk of [null, [], 'rig', 3]) assert.ok(validateRig(junk).length);
});

const doc = {cast: [{id: 'maya', name: 'Maya', rig: 'adult', wardrobe: ['evening']}, {id: 'ghost', name: 'G', rig: 'missing'}], characters: [example], assets: []};

test('cast resolves to its own rig and nobody is substituted', () => {
  const maya = resolveActor(doc, 'maya');
  assert.equal(maya.rig.id, 'adult');
  assert.equal(maya.palette.main, example.wardrobe.evening.main);
  assert.throws(() => resolveActor(doc, 'devon'), /Unknown character "devon"/);
  assert.throws(() => resolveActor(doc, 'ghost'), /no rig "missing"/);
  assert.throws(() => resolveActor(doc, undefined), /actorId/);
  assert.deepEqual(resolveActor({}, 'moss'), {kind: 'example', id: 'moss'});
  assert.deepEqual(resolveActor({}, undefined), {kind: 'example', id: 'pip'});
  const problems = castProblems({...doc, timeline: {scenes: [{layers: [{type: 'character', character: 'nobody'}]}]}});
  assert.deepEqual(problems.map((p) => p.path), ['cast.1', 'timeline.scenes.0.layers.0']);
});
