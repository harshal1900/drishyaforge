import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {mix, readWav} from '../scripts/lib/mix.mjs';
import {publicDir} from '../scripts/lib/workspace.mjs';
import {soundtrack} from '../src/studio/soundtrack.ts';

const props = {episode: 'fixture', take: 'take', video: {audio: {
  music: {enabled: false}, effects: {enabled: true, volume: 0.5},
}}};
const street = {file: 'assets/street.wav', at: [0, 0.2], volume: 1, changes: [{at: 'headphones', volume: 0.25}]};
const song = {file: 'assets/song.wav', at: [0, 0], volume: 0.5};
const scene = {id: 'listen', template: 'closing', from: 3, length: 33, props: {environmentSounds: [street, song]},
  lines: [{at: 3, frames: 30, file: 'voice.wav', cues: [{text: 'Put on', start: 0, end: 0.4}, {text: 'headphones', start: 0.4, end: 1}]}]};
const plan = (tracks) => soundtrack({...props, timed: [{...scene, props: {environmentSounds: tracks}}]}, {}, 30).sounds;

test('effect gains follow local playback time even when seeking backwards', () => {
  const [voice, ambience, continuous] = plan([street, song]);
  assert.equal(voice.volume, 1);
  assert.equal(ambience.from, 12);
  assert.equal(ambience.volume(6), 0.125);
  assert.equal(ambience.volume(5), 0.5);
  assert.equal(ambience.volume(24), 0);
  assert.equal(continuous.from, 6);
  assert.equal(continuous.volume(12), 0.25);
  assert.deepEqual(plan(undefined), [voice]);
  assert.deepEqual(soundtrack({...props, timed: [{...scene, lines: []}]}, {}, 30).sounds, []);
});

test('plain scenes keep default music, narration and template effects', () => {
  const defaults = {music: true, musicVolume: 0.4, duckedVolume: 0.1, effectsVolume: 0.3};
  const hook = {...scene, template: 'hook', props: {turn: 0.2}};
  const {sounds} = soundtrack({...props, video: undefined, timed: [hook]}, defaults, 30);
  assert.deepEqual(sounds.map(s => [s.layer, s.from, s.volume]), [
    ['narration', 6, 1], ['music', 0, 1], ['effects', 12, 0.3], ['effects', 68, 0.3],
  ]);
});

test('reject unsafe paths, invalid levels and missing or out-of-order cues', () => {
  for (const change of [{file: 'assets/../voice.wav'}, {at: [3, 0]}, {at: 'missing'}, {volume: 1.1},
    {changes: [{at: [0, 0.1], volume: 0}]}, {changes: [{at: ['headphones', 1], volume: 0}]}]) {
    assert.throws(() => plan([{...street, ...change}]), /environmentSounds|does not contain/);
  }
});

// One second of stereo 48 kHz PCM. Each tone starts at its peak to expose off-by-one samples.
const tone = (frequency, amplitude) => Int16Array.from({length: 48000}, (_, i) =>
  Math.round(amplitude * Math.cos(2 * Math.PI * frequency * i / 48000)));
const writeTone = (file, samples) => {
  const wav = Buffer.alloc(44 + samples.length * 4);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(192000, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  samples.forEach((v, i) => {wav.writeInt16LE(v, 44 + 4 * i); wav.writeInt16LE(v, 46 + 4 * i);});
  writeFileSync(file, wav);
};

test('stereo mix drops only ambience at 600 ms, preserves voice-only output and stays below clipping', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-audio-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const original = process.env.DRISHYAFORGE_WORKSPACE;
  process.env.DRISHYAFORGE_WORKSPACE = dir;
  t.after(() => {
    if (original === undefined) delete process.env.DRISHYAFORGE_WORKSPACE;
    else process.env.DRISHYAFORGE_WORKSPACE = original;
  });
  const base = path.join(publicDir(), 'episodes', props.episode);
  for (const sub of ['take', 'assets']) mkdirSync(path.join(base, sub), {recursive: true});
  const voice = tone(300, 8192), streetTone = tone(120, 16384), music = tone(600, 8192);
  writeTone(path.join(base, 'take/voice.wav'), voice);
  writeTone(path.join(base, street.file), streetTone);
  writeTone(path.join(base, song.file), music);
  const out = path.join(dir, 'mix.wav');
  for (const enabled of [true, false]) {
    mix({...props, video: {audio: {...props.video.audio, effects: {enabled, volume: 0.5}}}}, [scene], 42, out);
    const {channels, rate} = readWav(readFileSync(out));
    assert.equal(rate, 48000);
    assert.equal(channels.length, 2);
    for (const channel of channels) {
      assert.equal(channel.length, 67200);
      let peak = 0;
      for (let i = 0; i < channel.length; i++) {
        // Voice and song begin at 200 ms, street at 400 ms. Both effects end at 1200 ms.
        let expected = voice[i - 9600] ?? 0;
        if (enabled && i < 57600) {
          expected += (music[i - 9600] ?? 0) * 0.25;
          expected += (streetTone[i - 19200] ?? 0) * (i < 28800 ? 0.5 : 0.125);
        }
        assert.equal(channel[i] * 32768, Math.round(expected) || 0);
        peak = Math.max(peak, Math.abs(channel[i]));
      }
      assert.equal(peak, enabled ? 0.5625 : 0.25);
    }
  }
});
