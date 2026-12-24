// The one FFmpeg probe, LUT settings and the choice of FFmpeg for sound clean-up. Stand-ins only: nothing runs.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {mixTool} from '../engine/audio/mix-tool.mjs';
import {createEngine} from '../engine/index.mjs';
import {lutArgs, lutSettings, parseCube, writeCube} from '../engine/media/lut.mjs';
import {FFMPEG_FEATURES, fullFfmpeg, offered, parseEncoderList, probeFfmpeg} from '../engine/media/system-ffmpeg.mjs';

const FILTERS = ` ... lut3d            V->V       Adjust colors
 T.C afftdn           A->A       Denoise audio samples using FFT
 ... vidstabdetect    V->V       Extract relative transformations
`;
const ENCODERS = ` V..... = Video
 ------
 V....D libx264              libx264 H.264
 A....D aac                  AAC
`;

test('the probe reads filters, encoders and version, and assumes nothing it cannot read', async () => {
  const run = async (args) => ({stdout: args.includes('-filters') ? FILTERS : args.includes('-encoders') ? ENCODERS : 'ffmpeg version 7.1.1 Copyright'});
  const found = await probeFfmpeg(run);
  assert.deepEqual(found, {filters: ['lut3d', 'afftdn', 'vidstabdetect'], encoders: ['libx264', 'aac'], version: '7.1.1', detected: true});
  assert.deepEqual(parseEncoderList(ENCODERS), ['libx264', 'aac']);
  assert.ok(offered(found).includes('3D LUT grading'));
  assert.ok(!offered(found).includes('stabilisation (rotation and translation)'), 'one of the two vidstab filters is not enough');
  const none = await probeFfmpeg(async () => { throw new Error('no'); });
  assert.deepEqual([none.detected, offered(none)], [false, []]);
  assert.ok(Object.keys(FFMPEG_FEATURES).length > 5);
});

test('a tool without what is needed is refused, and a wrong path is said to be wrong', async () => {
  await assert.rejects(fullFfmpeg(['lut3d'], {env: {}}), {code: 'UNSUPPORTED', message: /DRISHYAFORGE_FFMPEG/});
  await assert.rejects(fullFfmpeg(['lut3d'], {env: {DRISHYAFORGE_FFMPEG: path.join(os.tmpdir(), 'df-no-such-ffmpeg')}}), {code: 'UNAVAILABLE'});
  await assert.rejects(fullFfmpeg(['lut3d'], {given: {filters: ['lut3d'], encoders: ['aac']}, encoders: ['libx264']}), {code: 'UNSUPPORTED', message: /libx264/});
});

const oneD = 'LUT_1D_SIZE 2\n0 0 0\n1 1 1';

test('1D and 3D LUTs, interpolation and strength become checked arguments', () => {
  const one = parseCube(oneD);
  assert.equal(one.dimensions, 1);
  assert.match(writeCube(one), /^LUT_1D_SIZE 2\n/);
  assert.deepEqual(lutSettings(one).needs, ['lut1d']);
  assert.throws(() => lutSettings(one, {interpolation: 'tetrahedral'}), {code: 'BAD_REQUEST'});
  for (const strength of [0, 1.5, NaN, '1']) assert.throws(() => lutSettings(one, {strength}), {code: 'BAD_REQUEST'});
  const full = lutArgs('in.mp4', 'out.mp4', 'look.cube', {video: true}).join(' ');
  assert.match(full, /-vf lut3d=file=look\.cube:interp=tetrahedral -map 0:v:0 -map 0:a:0\?/);
  const half = lutArgs('in.mp4', 'out.mp4', 'look.cube', {video: true, settings: lutSettings({dimensions: 3}, {strength: 0.5})});
  assert.match(half[half.indexOf('-filter_complex') + 1], /^\[0:v:0\]format=gbrp,split\[a\]\[b\];\[b\]lut3d=.*\[g\];\[g\]\[a\]blend=all_mode=normal:all_opacity=0\.5\[v\]$/);
});

test('sound clean-up uses the bundled FFmpeg unless only the person\'s can do it', async () => {
  const own = {filters: ['afftdn', 'amix', 'adelay', 'volume', 'loudnorm'], run: async () => {}};
  const processing = {narration: {noiseReduction: 'light'}};
  assert.equal((await mixTool(undefined, undefined, {given: own})).run, undefined);
  assert.equal((await mixTool(processing, undefined, {given: own})).run, own.run);
  assert.equal((await mixTool(processing, undefined, {env: {}})).run, undefined);
  assert.equal((await mixTool(processing, undefined, {given: {filters: ['afftdn']}})).run, undefined);
});

test('clean-up the bundled FFmpeg lacks is derived with the person\'s own', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'df-clean-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const ran = [];
  const engine = createEngine({dir: path.join(root, 'projects'), deps: {env: {}, inspect: async () => ({kind: 'audio', duration: 3}),
    ffmpeg: async () => assert.fail('the bundled ffmpeg cannot do this'),
    fullFfmpeg: {filters: ['afftdn'], run: async (args) => { ran.push(args); writeFileSync(args.at(-1), 'made'); }}}});
  const {id} = engine.createProject({name: 'C'});
  writeFileSync(path.join(root, 'take.wav'), 'x');
  const {asset} = await engine.importAsset(id, path.join(root, 'take.wav'));
  await engine.deriveAsset(id, asset.id, {type: 'cleanup', options: {noiseReduction: 'light'}});
  assert.match(ran[0].join(' '), /-af afftdn=nr=6/);
});
