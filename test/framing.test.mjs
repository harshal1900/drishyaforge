// Reframing, stabilisation and LUTs: analysis data to layer tracks, what the composition makes of them, and the
// ffmpeg arguments, with the tool mocked. Numbers and text only.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {planFocusTrack, planStabilisation} from '../engine/framing-plan.mjs';
import {stabiliseTransform, trackAt} from '../engine/framing.mjs';
import {createEngine} from '../engine/index.mjs';
import {parseCube, writeCube} from '../engine/media/lut.mjs';
import {parseDeshakeLog} from '../engine/media/motion.mjs';
import {filterPath} from '../engine/media/system-ffmpeg.mjs';
import {ENGINE_SOURCES} from '../engine/render/cache.mjs';
import {mediaGeometry} from '../src/timeline/layout.ts';

const subjects = [{t: 0, box: {x: 0, y: 0.2, w: 0.2, h: 0.5}}, {t: 5, box: {x: 0.7, y: 0.2, w: 0.2, h: 0.5}}];
const shake = Array.from({length: 60}, (_, i) => ({t: (i + 1) / 30, dx: i % 2 ? 0.01 : -0.01, dy: 0}));
const CUBE = 'TITLE "x"\nLUT_3D_SIZE 2\n' + Array.from({length: 8}, (_, i) => `${i & 1} ${(i >> 1) & 1} ${(i >> 2) & 1}`).join('\n') + '\n';

test('a subject box becomes a focus track that the framing follows', () => {
  const track = planFocusTrack(subjects, {smoothing: 0});
  assert.deepEqual(track.map((k) => k.x), [0.1, 0.8]);
  assert.ok(Math.abs(trackAt(track, 2.5).x - 0.45) < 1e-9);
  const at = (t) => mediaGeometry({width: 1920, height: 1080}, {x: 0, y: 0, w: 1080, h: 1920}, {focus: trackAt(track, t)}).shown.x;
  assert.ok(at(0) > at(5), 'the frame pans right with the subject');
  assert.throws(() => planFocusTrack([{t: 0, box: {x: 0.9, y: 0, w: 0.5, h: 1}}]), {code: 'BAD_REQUEST'});
});

test('stabilisation opposes the shake and scales only as far as needed to show no edge', () => {
  const {keys} = planStabilisation(shake);
  assert.ok(Math.max(...keys.map((k) => Math.abs(k.x))) > 0.003);
  assert.throws(() => planStabilisation(shake.map((s) => ({...s, dx: 0}))), {code: 'NOTHING_TO_DO'});
  const g = mediaGeometry({width: 1920, height: 1080}, {x: 0, y: 0, w: 1920, h: 1080}, {});
  for (const k of keys) {
    const s = stabiliseTransform(keys, k.t, g);
    const left = s.origin.x * (1 - s.scale) + g.media.x + s.x, right = left + g.media.w * s.scale;
    assert.ok(left <= 0.01 && right >= g.shown.w - 0.01, `edge shows at ${k.t}`);
    assert.ok(s.scale < 1.05);
  }
  assert.deepEqual(parseDeshakeLog('Ori x, Avg x\n19.2, 0, 0, -10.8, 0, 0, 0', {fps: 30, width: 1920, height: 1080}), [{t: 0.0333, dx: 0.01, dy: -0.01}]);
});

test('a .cube is read as numbers only, and a path is escaped for the filter graph', () => {
  assert.equal(parseCube(CUBE).values.length, 8);
  assert.ok(!writeCube(parseCube(CUBE)).includes('TITLE'));
  for (const bad of ['', 'LUT_1D_SIZE 4', 'LUT_3D_SIZE 2\n0 0 0', CUBE.replace('1 1 1', '1 1 nan'), 'LUT_3D_SIZE 999']) assert.throws(() => parseCube(bad), {code: 'BAD_REQUEST'});
  assert.equal(filterPath("C:\\a'b,c"), "C\\\\:/a\\\\\\'b\\,c");
});

test('the engine proposes both tracks, derives a graded copy, and refuses what it cannot do', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-frame-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const ran = [];
  const full = {filters: ['deshake', 'lut3d'], run: async (args) => {
    ran.push(args);
    const log = /deshake=filename=(.*)$/.exec(args[args.indexOf('-vf') + 1])?.[1];
    if (log) writeFileSync(log.replaceAll('\\', ''), shake.map((s) => `${s.dx * 1920}, 0, 0, 0, 0, 0`).join('\n'));
    else writeFileSync(args.at(-1), 'made');
  }};
  const inspect = async () => ({kind: 'video', width: 1920, height: 1080, fps: 30, duration: 10});
  const engine = createEngine({dir: path.join(root, 'projects'), deps: {inspect, fullFfmpeg: full}});
  const {id} = engine.createProject({name: 'F'});
  writeFileSync(path.join(root, 'clip.mp4'), 'not a video');
  const {asset} = await engine.importAsset(id, path.join(root, 'clip.mp4'));
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 's', duration: 5, layers: [{id: 'v', type: 'video', assetId: asset.id}, {id: 'n', type: 'color'}]}}]);
  const target = {sceneId: 's', layerId: 'v'};
  for (const input of [{subjects}, {motion: shake}, {analyse: true}]) {
    const plan = await engine.proposeFraming(id, {...target, ...input});
    engine.applyEdit(id, plan.ops, {baseRevision: plan.baseRevision});
  }
  const layer = engine.getProject(id).doc.timeline.scenes[0].layers[0];
  assert.ok(layer.focusTrack.length && layer.stabilize.keys.length);
  await assert.rejects(engine.proposeFraming(id, target), {code: 'BAD_REQUEST'});
  await assert.rejects(engine.proposeFraming(id, {sceneId: 's', layerId: 'n', subjects}), {code: 'UNSUPPORTED'});
  assert.throws(() => engine.applyEdit(id, [{op: 'updateLayer', ...target, changes: {fit: 'contain'}}]), {code: 'VALIDATION_FAILED'});

  const made = await engine.deriveAsset(id, asset.id, {type: 'lut', options: {cube: CUBE}});
  assert.equal(made.asset.rights.derivedFrom, asset.id);
  assert.match(ran.at(-1).join(' '), /-vf lut3d=file=.*look\.cube/);
  const bundled = createEngine({dir: path.join(root, 'projects'), deps: {inspect, fullFfmpeg: {filters: [], run: full.run}}});
  await assert.rejects(bundled.deriveAsset(id, asset.id, {type: 'lut', options: {cube: CUBE}}), {code: 'UNSUPPORTED'});
  await assert.rejects(bundled.proposeFraming(id, {...target, analyse: true}), {code: 'UNSUPPORTED'});

  const composition = readFileSync('src/timeline/Layers.tsx', 'utf8');
  for (const call of ['trackAt(layer.focusTrack', 'stabiliseTransform(layer.stabilize.keys']) assert.ok(composition.includes(call), call);
  assert.ok(ENGINE_SOURCES.includes('engine/framing.mjs'));
});
