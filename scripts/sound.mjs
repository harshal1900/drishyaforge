// Generates the background music and sound effects from code, so there are no licences to clear.
import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {publicDir} from './lib/workspace.mjs';

const RATE = 44100;
const dir = path.join(publicDir(), 'shared', 'audio') + path.sep;
mkdirSync(dir, {recursive: true});

const save = (name, seconds, sample, peak) => {
  const n = Math.round(seconds * RATE);
  const data = Float64Array.from({length: n}, (_, i) => sample(i / RATE, i));
  const gain = peak / data.reduce((m, x) => Math.max(m, Math.abs(x)), 1e-9);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  data.forEach((x, i) => buf.writeInt16LE(Math.round(x * gain * 32767), 44 + i * 2));
  writeFileSync(`${dir}${name}.wav`, buf);
};

let seed = 7;
const noise = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
const sine = (f, t) => Math.sin(2 * Math.PI * f * t);
const env = (t, length, attack = 0.01) => Math.min(1, t / attack) * Math.max(0, 1 - t / length) ** 2;

// Music: four slow chords with a soft pulse, looping cleanly every 16 seconds.
const chords = [[110, 220, 261.63, 329.63], [87.31, 174.61, 261.63, 349.23], [130.81, 196, 329.63, 392], [98, 196, 246.94, 293.66]];
save('music', 16, (t) => {
  const i = Math.floor(t / 4) % 4;
  const local = t % 4;
  const swell = Math.min(1, local / 0.9, (4 - local) / 0.9);
  const pad = chords[i].reduce((s, f, k) => s + (sine(f, t) + 0.5 * sine(f * 1.003, t)) / (k + 1.5), 0);
  const beat = t % 0.5;
  const pulse = sine(chords[i][1 + (Math.floor(t * 2) % 3)] * 2, t) * Math.exp(-beat * 11) * Math.min(1, beat / 0.005) * 0.22;
  return pad * swell * (0.85 + 0.15 * sine(0.25, t)) + pulse;
}, 0.16);

// A lighter second track for stories: a plucked tune over soft bass, looping every 8 seconds.
const tune = [523.25, 659.25, 783.99, 659.25, 587.33, 698.46, 880, 698.46, 523.25, 659.25, 783.99, 1046.5, 783.99, 659.25, 587.33, 493.88];
save('music-playful', 8, (t) => {
  const local = t % 0.5;
  const pluck = sine(tune[Math.floor(t * 2) % tune.length], t) * Math.exp(-local * 7) * Math.min(1, local / 0.008);
  const bass = sine([130.81, 146.83, 130.81, 98][Math.floor(t / 2) % 4], t) * Math.min(1, (t % 2) / 0.1, (2 - (t % 2)) / 0.3);
  return pluck + bass * 0.45;
}, 0.14);

let low = 0;
save('whoosh', 0.55, (t) => {
  low += (noise() - low) * (0.02 + 0.2 * Math.sin((Math.PI * t) / 0.55));
  return low * Math.sin((Math.PI * t) / 0.55) ** 2;
}, 0.22);
save('pop', 0.16, (t) => sine(520 + 900 * t, t) * env(t, 0.16, 0.004), 0.3);
save('send', 0.3, (t) => sine(420 + 1100 * t, t) * env(t, 0.3, 0.02), 0.18);
save('chime', 0.9, (t) => (sine(880, t) + 0.6 * sine(1318.5, t)) * env(t, 0.9, 0.006), 0.26);
if (!existsSync(`${dir}music.wav`)) throw new Error('Sound generation failed');
console.log('sound ready:', dir);
