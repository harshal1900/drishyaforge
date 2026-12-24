import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {mix} from '../scripts/lib/mix.mjs';
import {musicVolume} from '../src/studio/profile.ts';
import {curves, evaluate} from './helpers/ffmpeg-expression.mjs';

test('music ducks under speech that starts after the first loop, on the video clock', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-duck-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  // Five seconds of video whose only line runs from second 3 to 4; the song is looped by ffmpeg.
  const music = {enabled: true, track: 'file:assets/song.wav', volume: 0.5, duckedVolume: 0.1, fadeInSeconds: 0, fadeOutSeconds: 0};
  const video = {audio: {music, effects: {enabled: false, volume: 0}}};
  const timed = [{id: 's', template: 'closing', from: 0, length: 150, props: {}, lines: [{at: 90, frames: 30, file: 'voice.wav', cues: []}]}];
  const calls = [];
  mix({episode: 'fixture', take: 'take', video}, timed, 150, path.join(dir, 'mix.wav'), {run: (args) => { calls.push(args); writeFileSync(args.at(-1), 'sound'); }});
  const [args] = calls;
  assert.equal(args[args.indexOf('-stream_loop') + 1], '-1');
  const curve = curves(args[args.indexOf('-filter_complex') + 1]).at(-1);
  for (const frame of [15, 45, 75, 85, 100, 119, 125, 140]) {
    assert.ok(Math.abs(evaluate(curve, frame / 30) - musicVolume(frame, [[90, 120]], 150, 30, music)) < 1e-5, `frame ${frame}`);
  }
  assert.equal(readFileSync(path.join(dir, 'mix.wav'), 'utf8'), 'sound');
});

test('the renderer keeps counting frames across music loops, like the direct mix', () => {
  const source = readFileSync(new URL('../src/Episode.tsx', import.meta.url), 'utf8');
  assert.match(source, /loop loopVolumeCurveBehavior="extend"/);
});
