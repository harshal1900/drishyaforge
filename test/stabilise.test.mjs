// Stabilisation: the deshake log's conventions, and the two-pass vidstab derivation. No FFmpeg runs.
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {planStabilisation} from '../engine/framing-plan.mjs';
import {createEngine} from '../engine/index.mjs';
import {parseDeshakeLog} from '../engine/media/motion.mjs';
import {stabiliseArgs} from '../engine/media/vidstab.mjs';

const size = {fps: 10, width: 1000, height: 500};

test('a deshake log gives the movement of the picture, without the rotation term the filter adds', () => {
  // The picture jumps 20 px right and 10 px down: the logged block vector points back, so it is negative.
  assert.deepEqual(parseDeshakeLog('header\n-20, 0, 0, -10, 0, 0, 0, 0, 0', size), [{t: 0, dx: 0.02, dy: 0.02}]);
  // With an angle logged, the filter has added (cos a - 1)*p - sin a*p about the frame middle.
  const a = 0.02, px = -500, py = -250;
  const x = -20 + (Math.cos(a) - 1) * px - Math.sin(a) * py, y = -10 + Math.sin(a) * px + (Math.cos(a) - 1) * py;
  const [row] = parseDeshakeLog(`${x.toFixed(6)}, 0, 0, ${y.toFixed(6)}, 0, 0, ${a}, 0, 0`, size);
  assert.ok(Math.abs(row.dx - 0.02) < 1e-6 && Math.abs(row.dy - 0.02) < 1e-6);
});

test('the correction moves the picture against the shake, not with it', () => {
  // The picture jumps right on one frame (block vector negative) and back on the next.
  const rows = ['0,0,0,0,0,0', '0,0,0,0,0,0', '-20,0,0,0,0,0', '20,0,0,0,0,0', '0,0,0,0,0,0', '0,0,0,0,0,0'].join('\n');
  const {keys} = planStabilisation(parseDeshakeLog(rows, size), {smoothing: 2});
  assert.ok(keys[2].x < 0, 'the frame that moved right is pushed back to the left');
});

test('vidstab is run in two passes with checked settings', () => {
  const [detect, apply] = stabiliseArgs('in.mp4', 'out.mp4', 'camera.trf', {shakiness: 8, smoothing: 30});
  assert.match(detect.join(' '), /-vf vidstabdetect=result=camera\.trf:shakiness=8:accuracy=15 -f null -$/);
  assert.match(apply.join(' '), /vidstabtransform=input=camera\.trf:smoothing=30:optzoom=1:interpol=bicubic .*-c:a copy/);
  for (const bad of [{shakiness: 11}, {smoothing: 0}, {smoothing: '5:crop=black'}]) assert.throws(() => stabiliseArgs('a.mp4', 'b.mp4', 't', bad), {code: 'BAD_REQUEST'});
});

test('a stabilised copy is a new asset, and is refused without the filters', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'df-stab-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const ran = [];
  const run = async (args) => { ran.push(args); if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'steadied'); };
  const inspect = async () => ({kind: 'video', width: 1920, height: 1080, fps: 30, duration: 4});
  const make = (filters) => createEngine({dir: path.join(root, 'projects'), deps: {env: {}, inspect, ffmpeg: async () => assert.fail('not the bundled one'), fullFfmpeg: {filters, run}}});
  const engine = make(['vidstabdetect', 'vidstabtransform']);
  const {id} = engine.createProject({name: 'S'});
  writeFileSync(path.join(root, 'clip.mp4'), 'shaky');
  const {asset} = await engine.importAsset(id, path.join(root, 'clip.mp4'), {rights: {status: 'licensed', license: 'CC-BY-4.0', attribution: 'A'}});
  const made = await engine.deriveAsset(id, asset.id, {type: 'stabilize', options: {smoothing: 20}});
  assert.equal(made.asset.rights.derivedFrom, asset.id);
  assert.notEqual(made.asset.id, asset.id);
  assert.equal(ran.length, 2);
  await assert.rejects(make(['vidstabdetect']).deriveAsset(id, asset.id, {type: 'stabilize'}), {code: 'UNSUPPORTED', message: /vidstabtransform/});
  assert.equal(ran.length, 2);
  assert.ok(existsSync(path.join(root, 'clip.mp4')));
});
