import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cameraFor, layerGeometry, look} from '../src/story/mediaLayout.ts';

const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-6, `${m}: ${a} vs ${b}`);
const stage = {w: 1000, h: 500};

// A source with a distinctive pattern: its right half is the part we want. The crop must show exactly that half,
// scaled so the visible frame (shown) is filled and the hidden left half lies outside it.
test('crop shows only the chosen part of the source', () => {
  const g = layerGeometry({file: 'f', width: 400, height: 200, crop: {x: 0.5, y: 0, w: 0.5, h: 1}}, stage);
  // visible part is 200x200 (square), contained in the 1000x500 stage
  near(g.shown.w, 500, 'shown width');
  near(g.shown.h, 500, 'shown height');
  near(g.shown.x, 250, 'centred');
  // whole source is twice as wide as the visible part; shifted left by exactly one visible width
  near(g.media.w, 1000, 'source width');
  near(g.media.h, 500, 'source height');
  near(g.media.x, -500, 'offset hides the left half');
  near(g.media.y, 0, 'no vertical offset');
});

test('a crop on both axes keeps the source aspect ratio', () => {
  const g = layerGeometry({file: 'f', width: 800, height: 400, crop: {x: 0.25, y: 0.5, w: 0.5, h: 0.5}}, stage);
  near(g.media.w / g.media.h, 2, 'source aspect preserved');
  near(g.shown.w / g.shown.h, 2, 'cropped aspect (400x200)');
  near(g.media.x, (-0.25 * g.shown.w) / 0.5, 'x offset');
  near(g.media.y, (-0.5 * g.shown.h) / 0.5, 'y offset');
});

test('contain keeps the whole picture inside its box, cover fills it', () => {
  const layer = {file: 'f', width: 200, height: 100, box: {x: 0, y: 0, w: 0.5, h: 1}};
  const contain = layerGeometry(layer, stage);
  assert.ok(contain.shown.w <= contain.rect.w + 1e-6 && contain.shown.h <= contain.rect.h + 1e-6);
  const cover = layerGeometry({...layer, fit: 'cover'}, stage);
  assert.ok(cover.shown.w >= cover.rect.w - 1e-6 && cover.shown.h >= cover.rect.h - 1e-6);
  near(cover.shown.h, cover.rect.h, 'cover fills the height here');
});

test('portrait replaces box and crop only in portrait', () => {
  const layer = {file: 'f', width: 100, height: 100, box: {x: 0, y: 0, w: 1, h: 0.5}, portrait: {box: {x: 0, y: 0.5, w: 1, h: 0.5}, crop: {x: 0, y: 0, w: 1, h: 0.5}}};
  const wide = layerGeometry(layer, stage, false);
  const tall = layerGeometry(layer, {w: 500, h: 1000}, true);
  near(wide.rect.y, 0, 'wide uses box');
  near(tall.rect.y, 500, 'portrait uses its own box');
  near(tall.media.h, tall.shown.h / 0.5, 'portrait uses its own crop');
});

test('camera zooms to a box, stays inside the stage and portrait can replace the moves', () => {
  const c = look(stage, {x: 0.75, y: 0.5, w: 0.25, h: 0.5});
  near(c.s, 2, 'zoom');
  near(c.x, -1000, 'clamped to the right edge');
  near(c.y, -500, 'clamped to the bottom edge');
  assert.deepEqual(look(stage), {s: 1, x: 0, y: 0});
  const view = {camera: [{at: [0, 0]}], portraitCamera: [{at: [1, 0]}]};
  assert.equal(cameraFor(view, false), view.camera);
  assert.equal(cameraFor(view, true), view.portraitCamera);
  assert.equal(cameraFor({camera: view.camera}, true), view.camera);
});
