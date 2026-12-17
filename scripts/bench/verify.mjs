// Compares a joined video with the one rendered in a single pass: frame counts, sound length, joins and pictures.
// Usage: node scripts/bench/verify.mjs <single.mp4> <joined.mp4> <chunks/state.json>
import {mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {inflateSync} from 'node:zlib';
import {remotionResult} from '../lib/studio.mjs';

const [single, joined, stateFile] = process.argv.slice(2).map((p) => path.resolve(p));
const state = JSON.parse(readFileSync(stateFile, 'utf8'));
const run = (tool, args) => {
  const r = remotionResult([tool, ...args]);
  if (r.status !== 0) throw new Error(r.stderr);
  return r;
};
const probe = (file) => {
  const {streams} = JSON.parse(run('ffprobe', ['-v', 'error', '-count_packets', '-show_streams', '-of', 'json', file]).stdout);
  const v = streams.find((s) => s.codec_type === 'video'), a = streams.find((s) => s.codec_type === 'audio');
  return {frames: +v.nb_read_packets, video: +v.duration, audio: +a.duration};
};
// Just enough PNG reading for ffmpeg's 8-bit RGB output.
const pixels = (file) => {
  const data = readFileSync(file);
  let at = 8, width, height;
  const idat = [];
  while (at < data.length) {
    const length = data.readUInt32BE(at), type = data.toString('ascii', at + 4, at + 8), body = data.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') [width, height] = [body.readUInt32BE(0), body.readUInt32BE(4)];
    if (type === 'IDAT') idat.push(body);
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(idat)), stride = width * 3, out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x, a = x >= 3 ? out[i - 3] : 0, b = y ? out[i - stride] : 0, c = y && x >= 3 ? out[i - stride - 3] : 0;
      const p = a + b - c, paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      out[i] = raw[y * (stride + 1) + 1 + x] + [0, a, b, (a + b) >> 1, paeth][filter];
    }
  }
  return out;
};
const frames = (file) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-v-'));
  run('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'scale=108:-2,format=rgb24', '-f', 'image2', path.join(dir, '%06d.png')]);
  const all = readdirSync(dir).sort().map((f) => pixels(path.join(dir, f)));
  rmSync(dir, {recursive: true, force: true});
  return all;
};

const a = probe(single), b = probe(joined);
const expected = state.frames.reduce((s, n) => s + n, 0);
const one = frames(single), two = frames(joined);
const diff = one.map((f, i) => (two[i] ? f.reduce((s, x, k) => s + Math.abs(x - two[i][k]), 0) / f.length : 255));
const sorted = [...diff].sort((x, y) => x - y);
let at = 0;
const joins = state.frames.slice(0, -1).map((n) => (at += n));
const nearJoins = Math.max(0, ...joins.flatMap((j) => diff.slice(j - 2, j + 3)));
const report = {
  frames: {expected, single: a.frames, joined: b.frames},
  soundMinusPictureSeconds: {single: +(a.audio - a.video).toFixed(3), joined: +(b.audio - b.video).toFixed(3)},
  pictureDifference0to255: {mean: +(diff.reduce((s, x) => s + x, 0) / diff.length).toFixed(2), p99: +sorted[Math.floor(sorted.length * 0.99)].toFixed(2), worst: +sorted.at(-1).toFixed(2), worstAtJoins: +nearJoins.toFixed(2)},
  joins: joins.length,
  differingFrames: diff.map((d, i) => [i, +d.toFixed(1)]).filter(([, d]) => d > 8).map(([i, d]) => `${i}:${d}`),
  decodedFrames: {single: one.length, joined: two.length},
};
console.log(JSON.stringify(report));
process.exit(report.frames.joined === expected && two.length === expected ? 0 : 1);
