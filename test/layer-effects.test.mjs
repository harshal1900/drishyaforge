// Grading, blend modes and vector masks: what the composition asks for them, and what the schema refuses.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {applyOps} from '../engine/ops.mjs';
import {emptyDocument} from '../engine/schema.mjs';
import {blendMode, gradingStyle, vectorMask} from '../src/timeline/effects.ts';

const doc = () => applyOps(emptyDocument(), [{op: 'addScene', scene: {id: 's', duration: 3, layers: [{id: 'c', type: 'color', color: '#123456'}]}}]);
const set = (changes) => applyOps(doc(), [{op: 'updateLayer', sceneId: 's', layerId: 'c', changes}]);

test('grading becomes filters, and temperature a colour matrix', () => {
  assert.deepEqual(gradingStyle(undefined, 'g'), {});
  assert.deepEqual(gradingStyle({contrast: 0}, 'g'), {});
  assert.deepEqual(gradingStyle({contrast: 0.2, brightness: -0.1, saturation: -2}, 'g'), {filter: 'contrast(1.2) brightness(0.9) saturate(0)'});
  const warm = gradingStyle({temperature: 1}, 'g');
  assert.equal(warm.filter, 'url(#g)');
  assert.match(warm.matrix, /^1\.15 0 0 0 0 {2}0 1 0 0 0 {2}0 0 0\.85 /);
});

test('masks are clip paths, or a soft mask image when feathered', () => {
  assert.deepEqual(vectorMask('rounded'), {});
  assert.deepEqual(vectorMask('ellipse'), {clipPath: 'ellipse(50% 50% at 50% 50%)'});
  assert.deepEqual(vectorMask({type: 'rect', box: {x: 0.1, y: 0.2, w: 0.5, h: 0.5}}), {clipPath: 'inset(20% 40% 30% 10%)'});
  assert.deepEqual(vectorMask({type: 'polygon', points: [{x: 0, y: 0}, {x: 1, y: 0}, {x: 0.5, y: 1}]}), {clipPath: 'polygon(0% 0%, 100% 0%, 50% 100%)'});
  const soft = decodeURIComponent(vectorMask({type: 'feather'}).image);
  assert.match(soft, /feGaussianBlur stdDeviation="1\.8"/);
  assert.match(soft, /<rect x="3\.6" y="3\.6" width="92\.8"/);
  assert.match(decodeURIComponent(vectorMask({type: 'ellipse', feather: 0.5}).image), /<ellipse /);
});

test('accepted settings are drawn; anything the renderer cannot do is refused', () => {
  assert.equal(blendMode({blend: {mode: 'screen'}}), 'screen');
  assert.equal(blendMode({blend: {mode: 'normal'}}), undefined);
  set({grading: {temperature: -1}, blend: {mode: 'multiply'}, mask: {type: 'ellipse', feather: 0.3}});
  for (const changes of [{grading: {exposure: 1}}, {lut: 'a.cube'}, {blend: 'screen'}, {mask: {type: 'polygon'}}, {mask: {type: 'rect', invert: true}}]) {
    assert.throws(() => set(changes), {code: 'VALIDATION_FAILED'}, JSON.stringify(changes));
  }
  const layers = readFileSync('src/timeline/Layers.tsx', 'utf8');
  assert.match(layers, /from '\.\/effects'/);
  for (const call of ['gradingStyle(layer.grading', 'vectorMask(layer.mask)', 'blendMode(layer)']) assert.ok(layers.includes(call), call);
});
