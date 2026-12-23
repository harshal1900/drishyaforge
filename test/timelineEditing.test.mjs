// Type and export settings, transforms, crossfades and layer boxes. Pure functions and documents only.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applyOps} from '../engine/ops.mjs';
import {canvasSize, outputSettings, renderScale} from '../engine/output.mjs';
import {emptyDocument, validateDocument} from '../engine/schema.mjs';
import {FONTS} from '../engine/style.mjs';
import {captionCues, totalSeconds} from '../engine/timing.mjs';
import {clipAudio, speechIntervals} from '../src/timeline/audio.ts';
import {layerFrames} from '../src/timeline/boxes.ts';
import {captionBand, contentArea, layerBox, reframe} from '../src/timeline/layout.ts';
import {crossfadeInto, sceneFrames, sliceScene, totalFrames} from '../src/timeline/plan.ts';

const near = (a, b, label) => assert.ok(Math.abs(a - b) < 0.01, `${label}: ${a} is not ${b}`);
const assets = [
  {id: 'clip', kind: 'video', file: 'sources/c.mp4', hasAudio: true, duration: 30, width: 1920, height: 1080},
  {id: 'pic', kind: 'image', file: 'sources/p.png', width: 1000, height: 1000},
];
const base = () => ({...emptyDocument(), assets, timeline: {fps: 30, scenes: [
  {id: 'a', duration: 4, layers: [{id: 'av', type: 'video', assetId: 'clip'}, {id: 'ap', type: 'image', assetId: 'pic', at: 1, duration: 1}], narration: [{id: 'n1', text: 'first', seconds: 2}]},
  {id: 'b', duration: 3, layers: [{id: 'bv', type: 'video', assetId: 'clip', in: 10}, {id: 'bt', type: 'title', text: 'Hello'}], narration: [{id: 'n2', text: 'second', seconds: 1}]},
]}});
const find = (doc, id) => doc.timeline.scenes.flatMap((s) => s.layers).find((l) => l.id === id);
const on = (sceneId, layerId) => ({sceneId, layerId});
const refused = (ops, doc = base()) => assert.throws(() => applyOps(doc, ops), (e) => ['OP_INVALID', 'VALIDATION_FAILED'].includes(e.code), JSON.stringify(ops));

test('text and caption styles merge, clear and are validated', () => {
  let doc = applyOps(base(), [{op: 'setTextStyle', ...on('b', 'bt'), style: {family: 'serif', size: 80, color: '#ff8800'}}]);
  doc = applyOps(doc, [{op: 'setTextStyle', ...on('b', 'bt'), style: {size: null, weight: 500, align: 'left'}}]);
  assert.deepEqual(find(doc, 'bt').style, {family: 'serif', color: '#ff8800', weight: 500, align: 'left'});
  assert.equal(find(applyOps(doc, [{op: 'setTextStyle', ...on('b', 'bt'), style: null}]), 'bt').style, undefined);
  const captions = applyOps(doc, [{op: 'setCaptionStyle', changes: {family: 'mono', position: 'top', background: 'none', uppercase: true}}]).brief.captions;
  assert.deepEqual(captions, {enabled: true, family: 'mono', position: 'top', background: 'none', uppercase: true});
  for (const style of [{family: 'Comic Sans'}, {size: 4}, {color: 'url(x)'}, {weight: 450}, {shadow: true}]) refused([{op: 'setTextStyle', ...on('b', 'bt'), style}]);
  refused([{op: 'setTextStyle', ...on('a', 'av'), style: {size: 40}}]);
  refused([{op: 'setCaptionStyle', changes: {position: 'left'}}]);
  assert.ok(FONTS.every((f) => /(serif|monospace)$/.test(f.stack)), 'every stack ends in a generic family');
});

test('transforms apply to every shape or to one', () => {
  let doc = applyOps(base(), [{op: 'setTransform', ...on('b', 'bt'), scale: 1.5, box: {x: 0.1, y: 0.1, w: 0.5, h: 0.2}}]);
  doc = applyOps(doc, [{op: 'setTransform', ...on('b', 'bt'), format: 'vertical', rotation: 10, scale: 0.5}]);
  assert.equal(reframe(find(doc, 'bt'), 'landscape').scale, 1.5);
  assert.deepEqual([reframe(find(doc, 'bt'), 'vertical').scale, reframe(find(doc, 'bt'), 'vertical').rotation], [0.5, 10]);
  assert.equal(find(applyOps(doc, [{op: 'setTransform', ...on('b', 'bt'), format: 'vertical', rotation: null, scale: null}]), 'bt').formats, undefined);
  refused([{op: 'setTransform', ...on('b', 'bt'), format: 'vertical', opacity: 0.5}]);
  refused([{op: 'setTransform', ...on('b', 'bt'), text: 'no'}]);
  refused([{op: 'setTransform', ...on('b', 'bt'), crop: {x: 0.5, y: 0, w: 0.9, h: 1}}]);
});

test('freeze frame, zoom keys and animation settings', () => {
  let doc = applyOps(base(), [{op: 'updateLayer', ...on('b', 'bv'), changes: {at: 1, speed: 2}}, {op: 'freezeFrame', ...on('b', 'bv'), at: 2}]);
  assert.equal(find(doc, 'bv').freezeAt, 12);
  assert.equal(find(applyOps(doc, [{op: 'freezeFrame', ...on('b', 'bv'), at: null}]), 'bv').freezeAt, undefined);
  refused([{op: 'freezeFrame', ...on('b', 'bv'), at: 9}]);
  refused([{op: 'freezeFrame', ...on('b', 'bt'), at: 1}]);
  doc = applyOps(doc, [{op: 'setZoom', ...on('b', 'bv'), keys: [{t: 0, scale: 1}, {t: 2, scale: 1.4, x: 0.3, y: 0.5}]}]);
  assert.equal(find(doc, 'bv').zoom.length, 2);
  refused([{op: 'setZoom', ...on('b', 'bv'), keys: [{t: 0, scale: 99}]}]);
  doc = applyOps(doc, [{op: 'setAnimation', ...on('b', 'bt'), enter: {type: 'rise', seconds: 1}}, {op: 'setAnimation', ...on('b', 'bt'), enter: {easing: 'spring'}}]);
  assert.deepEqual(find(doc, 'bt').enter, {type: 'rise', seconds: 1, easing: 'spring'});
  refused([{op: 'setAnimation', ...on('b', 'bt'), exit: {seconds: 1}}]);
});

test('export settings set the pixel size and frame rate', () => {
  const doc = applyOps(base(), [{op: 'setExport', resolution: '720p', fps: 60}]);
  assert.deepEqual(outputSettings(doc, 'vertical'), {width: 720, height: 1280, fps: 60, resolution: '720p'});
  assert.equal(renderScale(doc, 'preview'), 0.6);
  assert.equal(outputSettings(applyOps(doc, [{op: 'setExport', resolution: '2160p'}]), 'landscape').width, 3840);
  refused([{op: 'setExport', resolution: '8k'}]);
  refused([{op: 'setExport', fps: 120}]);
});

test('a crossfade moves nothing on the timeline', () => {
  const doc = base();
  const faded = applyOps(doc, [{op: 'setTransition', sceneId: 'b', type: 'crossfade', seconds: 1}]);
  assert.equal(totalSeconds(faded), totalSeconds(doc));
  assert.equal(totalFrames(faded), 210);
  assert.deepEqual(captionCues(faded), captionCues(doc));
  assert.deepEqual(speechIntervals(faded), speechIntervals(doc));
  assert.deepEqual(sceneFrames(faded).map((s) => s.from), [0, 120]);
  const under = crossfadeInto(faded, 'b');
  assert.deepEqual([under.scene.id, under.overlap, under.frames], ['a', 30, 120]);
  assert.equal(crossfadeInto(faded, 'a'), undefined);
});

test('a crossfaded slice carries the outgoing scene, so its cache follows both', () => {
  const doc = applyOps(base(), [{op: 'setTransition', sceneId: 'b', type: 'crossfade'}]);
  const slice = sliceScene(doc, 'b');
  assert.equal(slice.outgoing.scene.id, 'a');
  assert.deepEqual(slice.doc.assets.map((a) => a.id), ['clip', 'pic']);
  assert.ok(!('audio' in slice.doc.timeline.scenes[0].transitionIn));
  assert.equal(sliceScene(base(), 'b').outgoing, undefined);
});

test('an audio crossfade overlaps clip sound with equal power and can be turned off', () => {
  const doc = applyOps(base(), [{op: 'setTransition', sceneId: 'b', type: 'crossfade', seconds: 1}]);
  const [out, incoming] = clipAudio(doc);
  assert.deepEqual([out.from, out.frames, incoming.from, incoming.frames], [0, 150, 120, 90]);
  near(out.gain(120), 1, 'full at the cut');
  near(out.gain(135) ** 2 + incoming.gain(15) ** 2, 1, 'equal power');
  near(out.gain(150), 0, 'gone');
  const hard = clipAudio(applyOps(doc, [{op: 'setTransition', sceneId: 'b', audio: false}]));
  assert.deepEqual([hard[0].frames, hard[1].gain(0)], [120, 1]);
});

test('layer boxes follow the composition at a moment in time', () => {
  const size = canvasSize('landscape');
  const doc = applyOps(base(), [{op: 'setTransform', ...on('b', 'bt'), box: {x: 0.2, y: 0.2, w: 0.4, h: 0.2}, scale: 2, rotation: 90}]);
  const first = layerFrames(doc, {format: 'landscape', time: 0.5, size});
  assert.deepEqual([first.sceneId, first.layers.map((l) => l.layerId)], ['a', ['av']]);
  const second = layerFrames(doc, {format: 'landscape', time: 5.5, size});
  assert.equal(second.sceneId, 'b');
  near(second.sceneTime, 1.5, 'scene time');
  const title = second.layers.find((l) => l.layerId === 'bt');
  near(title.rect.x, 0.2 * 1920, 'left');
  near(title.transform.width, 0.4 * 1920 * 2, 'scaled width');
  near(title.bounds.w, 0.2 * 1080 * 2, 'turned a quarter, width is the old height');
  assert.equal(title.moved, false);
  const low = layerFrames(applyOps(doc, [{op: 'setTransform', ...on('b', 'bt'), box: {x: 0, y: 0.8, w: 0.4, h: 0.2}}]), {format: 'landscape', time: 5.5, size});
  assert.equal(low.layers.find((l) => l.layerId === 'bt').moved, true);
  const contained = layerFrames(applyOps(doc, [{op: 'setTransform', ...on('a', 'ap'), fit: 'contain'}]), {format: 'landscape', time: 1.5, size}).layers[1];
  near(contained.content.w, contained.content.h, 'a square picture stays square');
});

test('captions moved to the top push key graphics below them', () => {
  const size = canvasSize('vertical');
  const band = captionBand('vertical', size, 1, 'top'), area = contentArea('vertical', size, true, 'top');
  assert.ok(area.y > band.y + band.h - 1e-9);
  assert.ok(layerBox({id: 't', type: 'title'}, 'vertical', size, true, 'top').y >= area.y - 1e-9);
});

test('older documents with none of the new settings still validate', () => {
  assert.deepEqual(validateDocument(base()), []);
});
