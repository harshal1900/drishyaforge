// Continuous speed ramps. `layer.ramp` is [{t, speed}] in seconds from the layer's start; the speed eases smoothly from
// one key to the next and holds before the first and after the last. Source time is the exact integral of the speed, so
// the picture, the sound, captions and edits all read the same curve. Pure, so the composition and Node share it.

export const isRamped = (layer) => Array.isArray(layer?.ramp) && layer.ramp.length > 0;

export const speedAt = (layer, t) => {
  if (!isRamped(layer)) return layer.speed ?? 1;
  const keys = layer.ramp;
  const next = keys.findIndex((k) => k.t > t);
  if (next === 0) return keys[0].speed;
  if (next < 0) return keys.at(-1).speed;
  const a = keys[next - 1], b = keys[next], x = (t - a.t) / (b.t - a.t);
  return a.speed + (b.speed - a.speed) * x * x * (3 - 2 * x);
};

// The integral of the speed from the first key to `t`.
const travelled = (keys, t) => {
  if (t <= keys[0].t) return (t - keys[0].t) * keys[0].speed;
  let sum = 0;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i], h = b.t - a.t, x = Math.min(1, (t - a.t) / h);
    sum += h * (a.speed * x + (b.speed - a.speed) * (x ** 3 - x ** 4 / 2));
    if (t <= b.t) return sum;
  }
  return sum + (t - keys.at(-1).t) * keys.at(-1).speed;
};

/** Seconds of source the layer has played `t` seconds after it starts. */
export const sourceSeconds = (layer, t) => (isRamped(layer) ? travelled(layer.ramp, t) - travelled(layer.ramp, 0) : t * (layer.speed ?? 1));

/** The inverse: when, from the layer's start, `seconds` of source have played. */
export const timeAtSource = (layer, seconds) => {
  if (!isRamped(layer)) return seconds / (layer.speed ?? 1);
  // Speeds stay within 0.25 to 4, which bounds the answer.
  let lo = 0, hi = Math.max(0, seconds) * 4 + 0.001;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (sourceSeconds(layer, mid) < seconds) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
};

/** The same ramp for a piece that starts `offset` seconds into the layer. */
export const shiftRamp = (ramp, offset) => ramp.map((k) => ({...k, t: Math.round((k.t - offset) * 1000) / 1000}));

// Sound cannot change tempo continuously, and resampling would change its pitch. It is played as short pieces of
// constant speed, each tempo-stretched with its pitch kept (atempo), and each covering exactly its share of the source.
export const PIECE_SECONDS = 0.25;
// Each piece is one more decoder for FFmpeg, so a very long ramp is cut into longer pieces.
export const MAX_PIECES = 240;

/** `frames` of a ramped layer as [{from, frames, in, speed}]: frames from its start, `in` in source seconds. */
export const rampPieces = (layer, frames, fps) => {
  const step = Math.max(1, Math.round(PIECE_SECONDS * fps), Math.ceil(frames / MAX_PIECES));
  const out = [];
  for (let from = 0; from < frames; from += step) {
    const length = Math.min(step, frames - from);
    const a = sourceSeconds(layer, from / fps), b = sourceSeconds(layer, (from + length) / fps);
    const piece = {from, frames: length, in: (layer.in ?? 0) + a, speed: Math.round(((b - a) / (length / fps)) * 10000) / 10000};
    const last = out.at(-1);
    // Stretches at one speed stay one piece, so they have no joins.
    if (last && Math.abs(last.speed - piece.speed) < 0.001) last.frames += length; else out.push(piece);
  }
  return out;
};
