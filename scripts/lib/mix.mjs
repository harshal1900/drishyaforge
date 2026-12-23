// Mixes a video's soundtrack straight from its sound files, in seconds instead of replaying the video in a browser.
// It follows what the renderer does: the same cues and volume per frame. Music loops; its curve follows the video's clock.
import {readFileSync, renameSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {musicVolume} from '../../src/studio/profile.ts';
import {soundtrack} from '../../src/studio/soundtrack.ts';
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

export const mix = (props, timed, frames, out) => {
  const {fps} = config().output, {audio} = config();
  const {sounds, speaking} = soundtrack({...props, timed}, {music: audio.music, musicVolume: audio.musicVolume, duckedVolume: audio.musicDuckedVolume, effectsVolume: audio.sfxVolume}, fps);
  const total = Math.round((frames / fps) * RATE), perFrame = RATE / fps;
  const left = new Float32Array(total), right = new Float32Array(total);
  const cache = new Map();
  const load = (src) => {
    if (!cache.has(src)) {
      const file = path.join(publicDir(), src);
      let wav = readWav(readFileSync(file));
      if (!wav) {
        // Your own music may be mp3 or m4a: let the bundled ffmpeg decode it first.
        remotion(['ffmpeg', '-v', 'error', '-y', '-i', file, '-c:a', 'pcm_s16le', `${out}.decoded.wav`]);
        wav = readWav(readFileSync(`${out}.decoded.wav`));
      }
      // The renderer spreads a mono file over two speakers at -3 dB; match its level.
      const gain = wav.channels.length === 1 ? Math.SQRT1_2 : 1;
      cache.set(src, wav.channels.slice(0, 2).map((c) => resample(c, wav.rate).map((v) => v * gain)));
    }
    return cache.get(src);
  };
  for (const s of sounds) {
    const channels = load(s.src);
    const l = channels[0], r = channels[1] ?? l;
    const start = Math.round(s.from * perFrame);
    if (!s.music) {
      const samples = Math.min(l.length, total - start);
      // Match Audio's local frame clock. Constant-volume files still mix in one pass.
      let i = 0;
      for (let frame = 0; i < samples; frame++) {
        const dynamic = typeof s.volume === 'function';
        const gain = dynamic ? s.volume(frame) : s.volume;
        const end = dynamic ? Math.min(samples, Math.round((frame + 1) * perFrame)) : samples;
        for (; i < end; i++) {
          left[start + i] += l[i] * gain;
          right[start + i] += r[i] * gain;
        }
      }
      continue;
    }
    const loopFrames = Math.floor((l.length / RATE) * fps), loop = Math.round(loopFrames * perFrame);
    // One gain per video frame, so dips and fades stay on the speech however often the file repeats.
    const curve = Float32Array.from({length: frames}, (_, f) => musicVolume(f, speaking, frames, fps, s.music));
    for (let i = 0; i < total; i++) {
      const j = i % loop, v = curve[Math.min(frames - 1, Math.floor(i / perFrame))];
      left[i] += l[j] * v;
      right[i] += r[j] * v;
    }
  }
  const buf = Buffer.alloc(44 + total * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + total * 4, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(total * 4, 40);
  const pcm = (x) => Math.max(-32768, Math.min(32767, Math.round(x * 32768)));
  for (let i = 0; i < total; i++) {
    buf.writeInt16LE(pcm(left[i]), 44 + i * 4);
    buf.writeInt16LE(pcm(right[i]), 46 + i * 4);
  }
  writeFileSync(`${out}.partial`, buf);
  renameSync(`${out}.partial`, out);
};
