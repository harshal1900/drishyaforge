// Sets, staged assets and what a scene slice carries to the renderer. No media is made.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {emptyDocument} from '../engine/schema.mjs';
import {placement, sceneryProblems, setFor, stageAssets, toRigSpace} from '../engine/rig-stage.mjs';
import {sliceScene} from '../src/timeline/plan.ts';
import rig from '../src/characters/rigs/adult.json' with {type: 'json'};

const set = {id: 'cafe', name: 'Cafe', background: [{color: '#202840'}, {assetId: 'wall'}], props: [{id: 'cup', at: {x: 0.5, y: 0.7}, size: {w: 0.05, h: 0.08}, shapes: [{kind: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#fff'}]}], lighting: [{color: '#ffaa66', opacity: 0.2}]};

test('sets are data only and a missing one has no stand-in', () => {
  assert.deepEqual(sceneryProblems({assets: [{id: 'wall', kind: 'image'}], sets: [set], timeline: {scenes: [{setId: 'cafe'}]}}), []);
  assert.equal(setFor({sets: [set]}, {id: 's'}), undefined);
  assert.throws(() => setFor({sets: []}, {id: 's', setId: 'cafe'}), /does not have/);
  assert.throws(() => setFor({sets: [{id: 'x', background: [{color: 'url(//evil)'}]}]}, {id: 's', setId: 'x'}), /hex colour/);
  assert.equal(sceneryProblems({sets: [{id: 'x', background: [{href: 'http://a'}]}], timeline: {scenes: [{setId: 'gone'}]}}).length, 2);
});

test('atlas and set pictures are staged, and a slice keeps what the picture depends on', () => {
  const sprited = {...rig, atlases: [{id: 'a', assetId: 'sheet', width: 10, height: 10, sprites: {}}]};
  const doc = {
    ...emptyDocument(), characters: [sprited], sets: [set],
    cast: [{id: 'maya', name: 'Maya', rig: 'adult', voiceId: 'af_bella'}],
    assets: ['sheet', 'wall', 'other'].map((id) => ({id, kind: 'image', file: `${id}.png`, sha256: id})),
    timeline: {fps: 30, scenes: [
      {id: 'one', setId: 'cafe', duration: 2, narration: [], layers: [{id: 'l1', type: 'character', actorId: 'maya'}], actions: [{type: 'sit', actorId: 'maya'}]},
      {id: 'two', setId: 'cafe', duration: 2, layers: [{id: 'l2', type: 'character', actorId: 'maya'}], narration: [{id: 'n', text: 'hi', speakerId: 'maya'}]},
    ]},
  };
  assert.deepEqual(stageAssets(doc, doc.timeline.scenes[0]).sort(), ['sheet', 'wall']);
  const slice = sliceScene(doc, 'two').doc;
  assert.equal(slice.timeline.scenes[0].carry.actors.maya.sit, 1);
  assert.equal(slice.timeline.scenes[0].narration[0].speakerId, 'maya');
  assert.deepEqual(slice.assets.map((a) => a.id).sort(), ['sheet', 'wall']);
  assert.deepEqual(slice.cast, [{id: 'maya', rig: 'adult', palette: undefined, wardrobe: undefined}]);
  assert.equal(slice.characters.length, 1);
  assert.equal(slice.sets.length, 1);
});

test('a rig stands on the floor of its box, and points convert back into it', () => {
  const rect = {x: 100, y: 50, w: 800, h: 600};
  assert.deepEqual(placement(rect, rig.size), {scale: 1, x: 300, y: 50});
  assert.deepEqual(toRigSpace({x: 500, y: 650}, rect, rig.size), {x: 200, y: 600});
});

test('a set may only show pictures the project has imported', () => {
  const doc = {assets: [{id: 'wall', kind: 'image'}, {id: 'clip', kind: 'video'}], sets: [{id: 's', name: 'S', background: [{assetId: 'wall'}], props: [{id: 'p', assetId: 'clip'}], foreground: [{assetId: 'gone'}]}], timeline: {scenes: []}};
  assert.deepEqual(sceneryProblems(doc).map((p) => p.path), ['sets.0.props.0.assetId', 'sets.0.foreground.0.assetId']);
});
