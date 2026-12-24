// The episode renderer's two gain rules as data, so they go through the same mixing core as timeline sounds. A curve
// is counted in whole video frames: `steps` on the sound's own clock, `music` on the video's clock.
const n = (v) => String(Math.round(v * 1e6) / 1e6);
const clamp = (v) => Math.min(1, Math.max(0, v));
const ramp = (x, from, to) => (to <= from ? (x >= to ? 1 : 0) : clamp((x - from) / (to - from)));
const rampExpression = (x, from, to) => (to <= from ? `gte(${x},${n(to)})` : `clip((${x}-${n(from)})/${n(to - from)},0,1)`);
// Absorbs the rounding of a time that falls exactly on a frame.
const EDGE = 0.001;

/** Nested in pairs, so a long list of spans does not nest deeply. */
export const maxExpression = (list) => (list.length === 1 ? list[0]
  : `max(${maxExpression(list.slice(0, list.length >> 1))},${maxExpression(list.slice(list.length >> 1))})`);

/** Gain `t` seconds after the sound starts. */
export const curveGain = (curve, start, t) => {
  if (curve.type === 'steps') {
    const frame = Math.floor(t * curve.fps + EDGE);
    return curve.steps.findLast(([at]) => at <= frame)?.[1] ?? 0;
  }
  const f = Math.floor((start + t) * curve.fps + EDGE);
  const near = Math.max(0, ...curve.spans.map(([a, b]) => Math.min(ramp(f, a - curve.attack, a), 1 - ramp(f, b, b + curve.release))));
  const fade = Math.min(ramp(f, 0, curve.fadeIn), 1 - ramp(f, curve.frames - curve.fadeOut, curve.frames - 1));
  return fade * (curve.volume + (curve.ducked - curve.volume) * near);
};

/** curveGain() as an ffmpeg expression of the sound's own time `t`. */
export const curveExpression = (curve, start) => {
  if (curve.type === 'steps') {
    const F = `floor(t*${n(curve.fps)}+${EDGE})`;
    let last = 0;
    const parts = curve.steps.map(([at, gain]) => {
      const change = gain - last;
      last = gain;
      return at <= 0 ? n(change) : `${n(change)}*gte(${F},${n(at)})`;
    });
    return parts.join('+').replaceAll('+-', '-') || '0';
  }
  const F = `floor((t+${n(start)})*${n(curve.fps)}+${EDGE})`;
  const fade = `min(${rampExpression(F, 0, curve.fadeIn)},1-${rampExpression(F, curve.frames - curve.fadeOut, curve.frames - 1)})`;
  const near = curve.spans.map(([a, b]) => `min(${rampExpression(F, a - curve.attack, a)},1-${rampExpression(F, b, b + curve.release)})`);
  const level = near.length ? `(${n(curve.volume)}+(${n(curve.ducked - curve.volume)})*${maxExpression(near)})` : n(curve.volume);
  return `${fade}*${level}`;
};
