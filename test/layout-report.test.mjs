// Widths from the bundled fonts' metrics, line breaking by them, and what the layout report finds. Numbers only.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fontMeasure} from '../engine/fonts/measure.mjs';
import {createEngine} from '../engine/index.mjs';
import {emptyDocument} from '../engine/schema.mjs';
import {layerFrames, layoutProblems} from '../src/timeline/boxes.ts';
import {captionWrap, fitText, textOverflows, wrapCues} from '../src/timeline/layout.ts';

const size = {width: 1920, height: 1080};
const measure = fontMeasure();

test('widths come from the fonts, shaped, heavier type being wider', () => {
  const regular = measure(400);
  assert.ok(regular('WWWW') > 2 * regular('iiii'), 'not an average width');
  assert.ok(measure(800)('Hello') > regular('Hello'));
  // Three letters and a virama make one conjunct, narrower than the letters apart.
  assert.ok(regular('क्ष') < regular('क') + regular('ष'));
  assert.equal(regular('مرحبا') > 0 && regular('שלום') > 0 && regular('નમસ્તે') > 0, true);
});

test('text is sized and broken by measured widths', () => {
  const rect = {w: 600, h: 120};
  const bold = measure(800);
  assert.ok(fitText('WWWWWWWWWWWW', rect, 100, 20, 1.18, bold) < fitText('iiiiiiiiiiii', rect, 100, 20, 1.18, bold));
  assert.equal(textOverflows('WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW', rect, 60, 1.18, bold), true);
  const wrap = captionWrap('landscape', size, {}, measure(700));
  const cues = wrapCues([{start: 0, end: 10, text: 'WWWW '.repeat(40).trim()}], wrap);
  const loose = wrapCues([{start: 0, end: 10, text: 'iiii '.repeat(40).trim()}], wrap);
  assert.ok(cues.length > loose.length);
});

const scene = (layers) => ({...emptyDocument({}), assets: [{id: 'pic', kind: 'image', file: 'sources/pic.png', width: 1920, height: 1080}], timeline: {fps: 30, scenes: [{id: 's', duration: 3, layers, narration: []}]}});

test('collisions, covered subjects and overflow are reported, per shape', () => {
  const doc = scene([
    {id: 'bg', type: 'image', assetId: 'pic', subjects: [{t: 0, x: 0.4, y: 0.3, w: 0.2, h: 0.4}]},
    {id: 'a', type: 'title', text: 'One', box: {x: 0.3, y: 0.3, w: 0.4, h: 0.3}},
    {id: 'b', type: 'text', text: 'Two', box: {x: 0.35, y: 0.4, w: 0.4, h: 0.3}},
    {id: 'c', type: 'text', text: 'word '.repeat(90).trim(), box: {x: 0.05, y: 0.05, w: 0.1, h: 0.05}},
  ]);
  const at = layerFrames(doc, {format: 'landscape', time: 2, size, measure});
  const codes = at.problems.map((p) => `${p.code}:${p.layerId}`);
  for (const code of ['LAYERS_OVERLAP:a', 'SUBJECT_COVERED:a', 'TEXT_OVERFLOWS:c']) assert.ok(codes.includes(code), `${code} in ${codes}`);
  const all = layoutProblems(doc, {format: 'landscape', size, measure});
  assert.equal(all.filter((p) => p.code === 'LAYERS_OVERLAP').length, 1, 'each problem once');
  assert.deepEqual(layoutProblems(scene([{id: 't', type: 'title', text: 'Fine'}]), {format: 'vertical', size: {width: 1080, height: 1920}, measure}), []);
});

test('the engine inspects a project\'s layout and names scripts it cannot draw', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-layout-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const engine = createEngine({dir: path.join(root, 'projects'), deps: {env: {DRISHYAFORGE_ADDONS: path.join(root, 'none')}}});
  const {id} = engine.createProject({name: 'L'});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 's', duration: 3, layers: [{id: 't', type: 'title', text: 'Hello สวัสดี'}]}}]);
  const report = await engine.getLayout(id, {format: 'portrait', time: 2});
  assert.equal(report.layers[0].layerId, 't');
  assert.deepEqual(report.missingFonts.map((m) => m.script), ['Thai']);
  assert.ok(Array.isArray(report.everywhere));
  await assert.rejects(engine.getLayout(id, {format: 'tall'}), {code: 'BAD_REQUEST'});
});
