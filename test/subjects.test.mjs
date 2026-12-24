// Subject detection: the arithmetic around the models, checked on hand-built numbers, and the engine's framing with a
// stand-in detector that checks what it is handed. No model, runtime or FFmpeg runs here; no media is made.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {crc32, deflateSync} from 'node:zlib';
import {planFocusTrack} from '../engine/framing-plan.mjs';
import {createEngine} from '../engine/index.mjs';
import {decodeFaces, decodeObjects, decodeSalient, toTensor} from '../engine/subjects/decode.mjs';
import {decodePng, orient} from '../engine/subjects/frames.mjs';
import {localDetector, primarySubject} from '../engine/subjects/index.mjs';
import {detectorStatus, fetchModels, installDetector, MODELS, modelDir, readModel} from '../engine/subjects/models.mjs';

const temp = (t) => { const d = mkdtempSync(path.join(tmpdir(), 'df-subj-')); t.after(() => rmSync(d, {recursive: true, force: true})); return d; };
const flat = (width, height, value = 100) => ({width, height, data: new Uint8Array(width * height * 3).fill(value)});

const png = (width, height, pixel, filter = 0) => {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    rows[y * (width * 3 + 1)] = filter;
    for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) {
      // Filter 1 stores the difference from the pixel to the left.
      rows[y * (width * 3 + 1) + 1 + x * 3 + c] = pixel(x, y, c) - (filter === 1 && x ? pixel(x - 1, y, c) : 0);
    }
  }
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
};

test('a PNG is read back, filtered rows included, and orientation turns it', () => {
  const pixel = (x, y, c) => x * 10 + y * 3 + c;
  for (const filter of [0, 1]) {
    const picture = decodePng(png(4, 3, pixel, filter));
    assert.deepEqual([picture.width, picture.height, picture.data[(2 * 4 + 3) * 3 + 1]], [4, 3, pixel(3, 2, 1)]);
  }
  const turned = orient(decodePng(png(4, 3, pixel)), 6);
  assert.deepEqual([turned.width, turned.height, turned.data[0]], [3, 4, pixel(0, 2, 0)]);
  assert.throws(() => decodePng(Buffer.from('not a picture at all, long enough to be looked at by it')), {code: 'TOOL_FAILED'});
});

test('the three model outputs become boxes, and weak ones become nothing', () => {
  const picture = flat(640, 320);
  const fit = toTensor(picture, 640, {bgr: true});
  assert.equal(fit.data.length, 3 * 640 * 640);
  assert.equal(fit.data[500 * 640], 0, 'below the picture is padding');
  const outputs = {};
  for (const s of [8, 16, 32]) Object.assign(outputs, {[`cls_${s}`]: new Float32Array((640 / s) ** 2), [`obj_${s}`]: new Float32Array((640 / s) ** 2), [`bbox_${s}`]: new Float32Array((640 / s) ** 2 * 4)});
  assert.deepEqual(decodeFaces(outputs, fit, picture), []);
  const i = 5 * 20 + 10; // row 5, column 10 at stride 32: centre (320, 160), 64 by 64 pixels
  outputs.cls_32[i] = 0.9; outputs.obj_32[i] = 0.9; outputs.bbox_32.set([0, 0, Math.log(2), Math.log(2)], i * 4);
  const [face] = decodeFaces(outputs, fit, picture);
  assert.deepEqual([face.box.x, face.box.y, face.box.w, face.box.h].map((v) => Math.round(v * 100) / 100), [0.45, 0.4, 0.1, 0.2]);

  const rows = new Float32Array(3549 * 85);
  const small = toTensor(picture, 416, {bgr: true, fill: 114});
  const at = 0 * 85; // first cell of stride 8
  rows.set([4, 4, Math.log(4), Math.log(4), 0.9], at); rows[at + 5 + 41] = 0.8;
  const [object] = decodeObjects(rows, small, picture);
  assert.deepEqual([object.label, Math.round(object.score * 100) / 100], ['cup', 0.72]);

  const map = new Float32Array(320 * 320);
  assert.deepEqual(decodeSalient(map), [], 'nothing salient is nothing');
  for (let y = 80; y < 160; y++) for (let x = 160; x < 240; x++) map[y * 320 + x] = 0.95;
  assert.deepEqual(decodeSalient(map)[0].box, {x: 0.5, y: 0.25, w: 0.25, h: 0.25});
  assert.deepEqual(decodeSalient(new Float32Array(320 * 320).fill(1)), [], 'everything salient is no subject');
});

test('the detector asks the models in turn, with the shapes they take, and uses saliency only when they find nothing', async () => {
  const asked = [];
  const ort = {
    Tensor: class { constructor(type, data, dims) { Object.assign(this, {type, data, dims}); assert.equal(data.length, dims.reduce((a, b) => a * b)); } },
    InferenceSession: {create: async (bytes) => {
      const name = Buffer.from(bytes).toString();
      const outputs = {faces: [8, 16, 32].flatMap((s) => [`cls_${s}`, `obj_${s}`, `bbox_${s}`]), objects: ['output'], salient: ['map']}[name];
      const size = {faces: 640, objects: 416, salient: 320}[name];
      return {inputNames: ['in'], outputNames: outputs, run: async ({in: tensor}) => {
        asked.push(name);
        assert.deepEqual(tensor.dims, [1, 3, size, size]);
        return Object.fromEntries(outputs.map((o) => [o, {data: new Float32Array(name === 'faces' ? (640 / Number(o.split('_')[1])) ** 2 * (o.startsWith('bbox') ? 4 : 1) : name === 'objects' ? 3549 * 85 : 320 * 320)}]));
      }};
    }},
  };
  const detect = await localDetector({}, {runtime: ort, read: (name) => Buffer.from(name)});
  assert.deepEqual(await detect(flat(32, 18)), []);
  assert.deepEqual(asked, ['faces', 'objects', 'salient']);
});

test('the primary subject carries on from before, and a close pair is framed together', () => {
  const person = (x, score = 0.9) => ({kind: 'object', label: 'person', score, box: {x, y: 0.2, w: 0.15, h: 0.6}});
  assert.equal(primarySubject([]), null);
  assert.equal(primarySubject([person(0.05, 0.8), person(0.7, 0.9)], {keep: 0.3}).box.x, 0.7);
  assert.equal(primarySubject([person(0.05, 0.8), person(0.7, 0.9)], {previous: person(0.06).box, keep: 0.3}).box.x, 0.05);
  const pair = primarySubject([person(0.4), person(0.57)], {keep: 0.5}).box;
  assert.ok(pair.w > 0.3, 'both are kept');
});

test('detected movement below the dead band holds still and a jump between shots is a cut', () => {
  const at = (t, x) => ({t, box: {x, y: 0.4, w: 0.1, h: 0.1}});
  const still = planFocusTrack([at(0, 0.3), at(1, 0.305), at(2, 0.295)], {smoothing: 0, deadband: 0.02});
  assert.deepEqual(new Set(still.map((k) => k.x)).size, 1);
  const cut = planFocusTrack([at(0, 0.1), at(1, 0.1), at(2, 0.8), at(3, 0.8)], {smoothing: 2, cut: 0.3});
  assert.deepEqual(cut.map((k) => [k.t, k.x]), [[0, 0.15], [1, 0.15], [1.999, 0.15], [2, 0.85], [3, 0.85]]);
});

test('models are fetched only when they match, checked again on load, and installed beside the runtime', async (t) => {
  const env = {DRISHYAFORGE_ADDONS: temp(t)};
  assert.equal(detectorStatus(env).ready, false);
  const bytes = Buffer.from('weights');
  const models = {faces: {file: 'f.onnx', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), url: 'https://example.invalid/f'}};
  const reply = (body) => async () => ({ok: true, arrayBuffer: async () => Uint8Array.from(body).buffer});
  await assert.rejects(fetchModels({env, models, get: reply(Buffer.from('tampers'))}), {code: 'BAD_MEDIA'});
  assert.throws(() => readModel('faces', env, models), {code: 'NOT_AVAILABLE'});
  let ran;
  const made = await installDetector({env, models, get: reply(bytes), run: async (dir) => { ran = dir; }});
  assert.deepEqual(made.fetched, ['faces']);
  assert.ok(JSON.parse(readFileSync(path.join(ran, 'package.json'), 'utf8')).dependencies['onnxruntime-web']);
  assert.deepEqual(readModel('faces', env, models), bytes);
  writeFileSync(path.join(modelDir(env), 'f.onnx'), 'changed');
  assert.throws(() => readModel('faces', env, models), {code: 'NOT_AVAILABLE'});
  for (const m of Object.values(MODELS)) assert.ok(/^[0-9a-f]{64}$/.test(m.sha256) && m.bytes > 0 && /^(MIT|Apache-2\.0)$/.test(m.licence));
});

test('the engine detects on real assets, frames by what it found, and says so when it found nothing', async (t) => {
  const root = temp(t);
  const ran = [];
  // Stands in for FFmpeg: checks what it was asked and writes the small pictures it would have.
  const ffmpeg = async (args) => {
    ran.push(args);
    assert.equal(args[args.indexOf('-vf') + 1], 'scale=640:640:force_original_aspect_ratio=decrease,format=rgb24');
    const out = args.at(-1);
    if (out.includes('%06d')) {
      assert.deepEqual([args[args.indexOf('-ss') + 1], args[args.indexOf('-t') + 1], args[args.indexOf('-r') + 1]], ['1', '4', '2']);
      for (let i = 1; i <= 8; i++) writeFileSync(out.replace('%06d', String(i).padStart(6, '0')), png(16, 9, () => i));
    } else writeFileSync(out, png(16, 9, () => 0));
  };
  let finds = true;
  const detector = async (picture) => (finds && picture.data[0] !== 3 ? [{kind: 'object', label: 'bottle', score: 0.9, box: {x: picture.data[0] < 5 ? 0.1 : 0.7, y: 0.3, w: 0.2, h: 0.4}}] : []);
  const inspect = async (file) => (file.endsWith('.mp4') ? {kind: 'video', width: 1920, height: 1080, fps: 30, duration: 10} : {kind: 'image', width: 1920, height: 1080});
  const engine = createEngine({dir: path.join(root, 'projects'), deps: {inspect, ffmpeg, subjectDetector: detector}});
  const {id} = engine.createProject({name: 'S'});
  writeFileSync(path.join(root, 'clip.mp4'), 'not a video');
  writeFileSync(path.join(root, 'shot.png'), png(2, 2, () => 0));
  const clip = (await engine.importAsset(id, path.join(root, 'clip.mp4'))).asset;
  const shot = (await engine.importAsset(id, path.join(root, 'shot.png'))).asset;
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 's', duration: 4, layers: [{id: 'v', type: 'video', assetId: clip.id, in: 1}, {id: 'i', type: 'image', assetId: shot.id}]}}]);

  const found = await engine.detectSubjects(id, {assetId: shot.id});
  assert.equal(found.samples[0].label, 'bottle');

  const plan = await engine.proposeFraming(id, {sceneId: 's', layerId: 'v', detect: true});
  assert.deepEqual(plan.detected, {looked: 8, empty: 1, subjects: ['bottle']});
  assert.match(plan.warnings.join(' '), /1 of 8/);
  const {focusTrack, subjects} = plan.ops[0].changes;
  assert.ok(focusTrack[0].x < 0.25 && focusTrack.at(-1).x > 0.75);
  assert.equal(subjects.length, 7);
  engine.applyEdit(id, plan.ops, {baseRevision: plan.baseRevision});

  const still = await engine.proposeFraming(id, {sceneId: 's', layerId: 'i', detect: true});
  assert.deepEqual(still.ops[0].changes.focus, {x: 0.2, y: 0.5});
  engine.applyEdit(id, still.ops);
  // Boxes the person supplies are used as given, without looking.
  const before = ran.length;
  const given = await engine.proposeFraming(id, {sceneId: 's', layerId: 'i', subjects: [{t: 0, box: {x: 0.5, y: 0.5, w: 0.2, h: 0.2}}]});
  assert.deepEqual(given.ops[0].changes.focus, {x: 0.6, y: 0.6});
  assert.equal(ran.length, before);

  finds = false;
  await assert.rejects(engine.proposeFraming(id, {sceneId: 's', layerId: 'i', detect: true}), {code: 'NOTHING_TO_DO'});
  const remote = createEngine({dir: path.join(root, 'projects'), localVoiceOnly: true, deps: {inspect, ffmpeg, subjectDetector: detector}});
  await assert.rejects(remote.detectSubjects(id, {assetId: shot.id}), {code: 'NOT_AVAILABLE'});
  assert.throws(() => engine.applyEdit(id, [{op: 'updateLayer', sceneId: 's', layerId: 'i', changes: {subjects: [{t: 0, x: 2, y: 0, w: 1, h: 1}]}}]), {code: 'VALIDATION_FAILED'});
});

test('without the add-on the engine says how to get it', async (t) => {
  const env = {DRISHYAFORGE_ADDONS: temp(t)};
  mkdirSync(env.DRISHYAFORGE_ADDONS, {recursive: true});
  await assert.rejects(localDetector(env), {code: 'NOT_AVAILABLE', message: /df detector install/});
});
