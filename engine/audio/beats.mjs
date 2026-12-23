// Beat detection over PCM samples already in memory: onsets from rises in energy, a tempo from how those rises
// repeat, then an even grid at the best phase. The same samples always give the same answer. It suits music
// with a steady pulse; a low `confidence` means the grid should not be trusted.
import {EngineError} from '../schema.mjs';

const HOP_SECONDS = 0.01;
const round = (t) => Math.round(t * 1000) / 1000;

/** `audio` is {rate, samples} or {rate, channels: [left, right]}, with samples from -1 to 1. */
export const detectBeats = ({rate, samples, channels = [samples]}, {minBpm = 60, maxBpm = 200} = {}) => {
  if (!(rate >= 8000) || !channels[0]?.length) throw new EngineError('BAD_REQUEST', 'beat detection needs samples and their rate');
  const hop = Math.round(rate * HOP_SECONDS), step = hop / rate;
  const count = Math.floor(channels[0].length / hop);
  const level = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    let sum = 0;
    for (const c of channels) for (let j = i * hop; j < (i + 1) * hop; j++) sum += c[j] * c[j];
    level[i] = Math.log1p((1000 * sum) / (hop * channels.length));
  }
  const rise = Float64Array.from(level, (v, i) => Math.max(0, v - (i ? level[i - 1] : 0)));

  const onsets = [];
  const reach = Math.round(0.5 / step), gap = Math.round(0.1 / step);
  for (let i = 0, last = -gap; i < count; i++) {
    if (rise[i] < 0.1 || i - last < gap || rise[i] < rise[i - 1] || rise[i] < rise[i + 1]) continue;
    const near = rise.subarray(Math.max(0, i - reach), i + reach + 1);
    if (rise[i] > (1.5 * near.reduce((a, b) => a + b, 0)) / near.length) { onsets.push(round(i * step)); last = i; }
  }

  // Each rise is widened a little so a tempo between two hop counts still lines up.
  const soft = Float64Array.from(rise, (v, i) => v + 0.5 * ((rise[i - 1] ?? 0) + (rise[i + 1] ?? 0)));
  const match = (lag) => {
    let sum = 0;
    for (let i = lag; i < count; i++) sum += soft[i] * soft[i - lag];
    return sum / (count - lag);
  };
  const energy = count ? soft.reduce((a, b) => a + b * b, 0) / count : 0;
  const shortest = Math.floor(60 / maxBpm / step), longest = Math.min(Math.ceil(60 / minBpm / step), Math.floor(count / 2));
  let best = 0, score = 0;
  for (let lag = shortest; lag <= longest; lag++) {
    const s = match(lag);
    if (s > score * 1.05) { score = s; best = lag; }
  }
  if (!best || onsets.length < 4 || !energy) return {bpm: null, beats: [], onsets, confidence: 0};

  // The period to a fraction of a hop, from a repeat many beats later.
  let period = best;
  for (let many = 2; many * period < count / 2; many *= 2) {
    const around = Math.round(many * period);
    let at = around, top = -1;
    for (let lag = around - 2; lag <= around + 2; lag++) { const s = match(lag); if (s > top) { top = s; at = lag; } }
    period = at / many;
  }
  let phase = 0, weight = -1;
  for (let start = 0; start < Math.round(period); start++) {
    let sum = 0;
    for (let at = start; at < count; at += period) sum += soft[Math.round(at)] ?? 0;
    if (sum > weight) { weight = sum; phase = start; }
  }
  const beats = [];
  for (let at = phase; at < count; at += period) beats.push(round(at * step));
  return {bpm: Math.round((60 / (period * step)) * 10) / 10, beats, onsets, confidence: round(Math.min(1, score / energy))};
};
