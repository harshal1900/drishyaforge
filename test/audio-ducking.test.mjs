import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {mix, readWav} from '../scripts/lib/mix.mjs';
import {publicDir} from '../scripts/lib/workspace.mjs';
import {musicVolume} from '../src/studio/profile.ts';

const writeWav = (file, value, frames) => {
  const wav = Buffer.alloc(44 + frames * 4);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(192000, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(frames * 4, 40);
  for (let i = 0; i < frames * 2; i++) wav.writeInt16LE(value, 44 + 2 * i);
  writeFileSync(file, wav);
};

test('music ducks under speech that starts after the first loop, on the video clock', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-duck-'));
  const original = process.env.DRISHYAFORGE_WORKSPACE;
  process.env.DRISHYAFORGE_WORKSPACE = dir;
  t.after(() => {
    if (original === undefined) delete process.env.DRISHYAFORGE_WORKSPACE;
    else process.env.DRISHYAFORGE_WORKSPACE = original;
    rmSync(dir, {recursive: true, force: true});
  });
  const base = path.join(publicDir(), 'episodes', 'fixture');
  for (const sub of ['take', 'assets']) mkdirSync(path.join(base, sub), {recursive: true});
  // A one-second song in a five-second video whose only line runs from second 3 to 4.
  writeWav(path.join(base, 'assets/song.wav'), 16384, 48000);
  writeWav(path.join(base, 'take/voice.wav'), 0, 48000);
  const music = {enabled: true, track: 'file:assets/song.wav', volume: 0.5, duckedVolume: 0.1, fadeInSeconds: 0, fadeOutSeconds: 0};
  const video = {audio: {music, effects: {enabled: false, volume: 0}}};
  const timed = [{id: 's', template: 'closing', from: 0, length: 150, props: {}, lines: [{at: 90, frames: 30, file: 'voice.wav', cues: []}]}];
  const out = path.join(dir, 'mix.wav');
  mix({episode: 'fixture', take: 'take', video}, timed, 150, out);
  const [left] = readWav(readFileSync(out)).channels;
  for (const frame of [15, 45, 75, 100, 119, 140]) {
    const expected = 16384 * musicVolume(frame, [[90, 120]], 150, 30, music);
    assert.ok(Math.abs(left[frame * 1600] * 32768 - expected) <= 1, `frame ${frame}`);
  }
});

test('the renderer keeps counting frames across music loops, like the direct mix', () => {
  const source = readFileSync(new URL('../src/Episode.tsx', import.meta.url), 'utf8');
  assert.match(source, /loop loopVolumeCurveBehavior="extend"/);
});
