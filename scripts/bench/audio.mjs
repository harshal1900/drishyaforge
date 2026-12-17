// Compares two soundtracks sample by sample. Usage: node scripts/bench/audio.mjs <reference video or wav> <other>
import {readFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readWav, resample} from '../lib/mix.mjs';
import {remotion} from '../lib/studio.mjs';

const load = (file, i) => {
  const wav = path.join(os.tmpdir(), `df-audio-${process.pid}-${i}.wav`);
  remotion(['ffmpeg', '-v', 'error', '-y', '-i', path.resolve(file), '-vn', '-c:a', 'pcm_s16le', wav]);
  const w = readWav(readFileSync(wav));
  return w.channels.map((c) => resample(c, w.rate));
};
const [a, b] = process.argv.slice(2).map(load);
const db = (x) => +(10 * Math.log10(x + 1e-20)).toFixed(1);
const n = Math.min(a[0].length, b[0].length);
let level = 0, error = 0, worst = -200, worstAt = 0;
for (let start = 0; start < n; start += 48000) {
  let l = 0, e = 0;
  for (let c = 0; c < 2; c++) for (let i = start; i < Math.min(n, start + 48000); i++) {
    l += a[c][i] ** 2;
    e += (a[c][i] - b[c][i]) ** 2;
  }
  level += l;
  error += e;
  const rel = db(e / (l + 1e-9));
  if (rel > worst) (worst = rel), (worstAt = start / 48000);
}
console.log(JSON.stringify({seconds: [a[0].length / 48000, b[0].length / 48000], differenceBelowSignalDb: -db(error / level), worstSecondDb: -worst, worstAt}));
