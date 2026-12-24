// An episode's soundtrack, mixed straight from its sound files by the engine's mixing core (engine/audio), in seconds
// instead of replaying the video in a browser. The levels are the composition's: src/studio/soundtrack.ts.
import {readFileSync, renameSync, rmSync} from 'node:fs';
import path from 'node:path';
import {runMixSync} from '../../engine/audio/ffmpeg-command.mjs';
import {ffmpegMixArgs} from '../../engine/audio/ffmpeg-mix.mjs';
import {planSoundtrack} from '../../engine/audio/soundtrack-plan.mjs';
import {config, publicDir, remotion} from './studio.mjs';

const RATE = 48000;

/** Mono or stereo WAV (16-bit or float) as channels of samples; null for anything else. */
export const readWav = (buf) => {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  let fmt, data;
  for (let i = 12; i + 8 <= buf.length; ) {
    const id = buf.toString('ascii', i, i + 4), size = buf.readUInt32LE(i + 4), body = buf.subarray(i + 8, i + 8 + size);
    if (id === 'fmt ') fmt = {code: body.readUInt16LE(0), channels: body.readUInt16LE(2), rate: body.readUInt32LE(4), bits: body.readUInt16LE(14)};
    if (id === 'data') data = body;
    i += 8 + size + (size % 2);
  }
  if (!fmt || !data) return null;
  const float = fmt.code === 3 && fmt.bits === 32;
  if (!float && !(fmt.code === 1 && fmt.bits === 16)) return null;
  const width = fmt.bits / 8, frames = Math.floor(data.length / width / fmt.channels);
  const channels = Array.from({length: fmt.channels}, (_, c) =>
    Float32Array.from({length: frames}, (_, i) => {
      const o = (i * fmt.channels + c) * width;
      return float ? data.readFloatLE(o) : data.readInt16LE(o) / 32768;
    }));
  return {rate: fmt.rate, channels};
};

// Band-limited resampling (windowed sinc), with the filter worked out once for 512 positions between samples.
export const resample = (x, from, to = RATE) => {
  if (from === to) return x;
  const n = Math.round((x.length * to) / from), cutoff = Math.min(1, to / from), half = 16 / cutoff;
  const reach = Math.ceil(half), STEPS = 512;
  const table = Array.from({length: STEPS}, (_, p) => Float64Array.from({length: reach * 2 + 1}, (_, j) => {
    const d = p / STEPS - (j - reach), a = Math.PI * d * cutoff;
    return Math.abs(d) > half ? 0 : (d === 0 ? 1 : Math.sin(a) / a) * (0.5 + 0.5 * Math.cos((Math.PI * d) / half)) * cutoff;
  }));
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = (i * from) / to, base = Math.floor(t), taps = table[Math.min(STEPS - 1, Math.round((t - base) * STEPS))];
    let sum = 0;
    for (let j = Math.max(0, reach - base); j < taps.length && base + j - reach < x.length; j++) sum += x[base + j - reach] * taps[j];
    y[i] = sum;
  }
  return y;
};

/** `deps.run` replaces the bundled ffmpeg in tests. */
export const mix = (props, timed, frames, out, deps = {}) => {
  const run = deps.run ?? ((args) => remotion(['ffmpeg', ...args], {stdio: ['ignore', 'inherit', 'pipe']}));
  const plan = planSoundtrack(props, timed, frames, {fps: config().output.fps, audio: config().audio});
  const files = Object.fromEntries(plan.tracks.map((t) => [t.assetId, path.join(publicDir(), t.assetId)]));
  const partial = `${out}.partial.wav`;
  rmSync(partial, {force: true});
  // The failure's own text is kept, so an ffmpeg without `-/filter_complex` can be recognised.
  runMixSync(ffmpegMixArgs(plan, files, partial), run);
  renameSync(partial, out);
};
