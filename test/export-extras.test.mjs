import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chapterManifest} from '../engine/chapters.mjs';
import {applyOps} from '../engine/ops.mjs';
import {outputSettings} from '../engine/output.mjs';
import {emptyDocument, validateDocument} from '../engine/schema.mjs';

const doc = () => applyOps({...emptyDocument(), assets: [{id: 'v1', kind: 'video', file: 'sources/a.mp4', duration: 30, width: 1920, height: 1080}]},
  [{op: 'addScene', scene: {id: 's1', duration: 6, layers: [{id: 'l1', type: 'video', assetId: 'v1'}, {id: 't1', type: 'title', text: 'Opening'}]}}]);

test('custom sizes are bounded and used', () => {
  const sized = applyOps(doc(), [{op: 'setExport', sizes: {landscape: {width: 1920, height: 800}}, stems: true}]);
  assert.equal(outputSettings(sized, 'landscape').height, 800);
  assert.deepEqual(validateDocument(sized), []);
  for (const size of [{width: 3840, height: 2160}, {width: 800, height: 1920}, {width: 1281, height: 720}]) {
    assert.throws(() => applyOps(doc(), [{op: 'setExport', sizes: {landscape: size}}]), {code: 'VALIDATION_FAILED'});
  }
});

test('a speed ramp steps through the same source, and chapters follow the scenes', () => {
  const ramped = applyOps(doc(), [{op: 'speedRamp', sceneId: 's1', from: 1, to: 2, steps: 3}]);
  const parts = ramped.timeline.scenes.map((s) => ({duration: s.duration, ...s.layers.find((l) => l.type === 'video')}));
  assert.deepEqual(parts.map((p) => p.speed), [1, 1.5, 2]);
  assert.deepEqual(parts.map((p) => p.in ?? 0), [0, 2, 4]);
  assert.ok(parts.every((p) => Math.abs(p.duration * p.speed - 2) < 0.01));
  const manifest = chapterManifest(ramped);
  assert.equal(manifest.chapters[0].title, 'Opening');
  assert.equal(manifest.chapters[1].start, manifest.chapters[0].end);
  assert.equal(manifest.continuity.recurring.find((r) => r.id === 'v1').scenes.length, 3);
});
