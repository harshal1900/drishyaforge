// Each shape gets its own arrangement, checked as numbers through the engine. Nothing is drawn.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {composeShapes} from '../engine/compose.mjs';
import {createEngine} from '../engine/index.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const doc = (layers, brief = {}) => ({...emptyDocument({formats: ['landscape', 'vertical'], ...brief}), assets: [{id: 'pic', kind: 'image', file: 'sources/pic.png', width: 1920, height: 1080}], timeline: {fps: 30, scenes: [{id: 's', duration: 3, layers, narration: []}]}});
const boxes = (result, format) => Object.fromEntries(result.ops.map((o) => [o.layerId, o.changes.formats[format].box]));
const apart = (a, b) => a.x + a.w <= b.x + 1e-3 || b.x + b.w <= a.x + 1e-3 || a.y + a.h <= b.y + 1e-3 || b.y + b.h <= a.y + 1e-3;

test('a contained picture and its words sit side by side when wide and stacked when tall', async () => {
  const made = await composeShapes(doc([{id: 'm', type: 'image', assetId: 'pic', fit: 'contain'}, {id: 't', type: 'title', text: 'Hello'}, {id: 'c', type: 'cta', text: 'Go'}]));
  const wide = boxes(made, 'landscape'), tall = boxes(made, 'vertical');
  assert.ok(wide.t.x > wide.m.x + wide.m.w, 'beside');
  assert.ok(tall.m.y > tall.c.y + tall.c.h, 'below');
  for (const set of [wide, tall]) assert.ok(apart(set.m, set.t) && apart(set.t, set.c) && apart(set.m, set.c));
  assert.deepEqual(made.problems.filter((p) => p.code === 'LAYERS_OVERLAP' || p.code === 'COVERS_CAPTION'), []);
});

test('words over a full picture go to where the subject is not, separately for each shape', async () => {
  const layers = (x, y) => [{id: 'bg', type: 'image', assetId: 'pic', focus: {x: x + 0.1, y: 0.5}, subjects: [{t: 0, x, y, w: 0.2, h: 0.35}]}, {id: 't', type: 'title', text: 'Hello'}];
  const left = boxes(await composeShapes(doc(layers(0.05, 0.3))), 'landscape').t;
  const right = boxes(await composeShapes(doc(layers(0.75, 0.3))), 'landscape').t;
  assert.ok(left.x > 0.5 && right.x < 0.2, `${left.x} ${right.x}`);
  const low = boxes(await composeShapes(doc(layers(0.4, 0.62))), 'vertical').t;
  assert.ok(low.y + low.h < 0.6, 'above a subject near the foot');
});

test('boxes set by hand stay, and the engine proposes without saving', async (t) => {
  const mine = {x: 0.1, y: 0.1, w: 0.3, h: 0.2};
  const made = await composeShapes(doc([{id: 't', type: 'title', text: 'A', formats: {landscape: {box: mine}}}]));
  assert.equal(made.kept, 1);
  assert.deepEqual(made.ops[0].changes.formats.landscape.box, mine);
  await assert.rejects(composeShapes(doc([{id: 'k', type: 'color'}])), {code: 'NOTHING_TO_DO'});

  const root = mkdtempSync(path.join(tmpdir(), 'df-compose-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const engine = createEngine({dir: path.join(root, 'projects')});
  const {id} = engine.createProject({name: 'C', brief: {formats: ['square']}});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 's', duration: 3, layers: [{id: 't', type: 'title', text: 'Hi'}]}}]);
  const proposal = await engine.proposeComposition(id);
  assert.equal(engine.getProject(id).doc.timeline.scenes[0].layers[0].formats, undefined);
  engine.applyEdit(id, proposal.ops, {baseRevision: proposal.baseRevision});
  assert.ok(engine.getProject(id).doc.timeline.scenes[0].layers[0].formats.square.box);
});
