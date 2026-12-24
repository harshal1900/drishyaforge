// Content-aware reframing and stabilisation as data. An analysis (a subject box per moment, or the camera's motion per
// frame) becomes a track for the layer, in source seconds. Both planners refuse input that would change nothing.
import {EngineError} from './schema.mjs';

const round = (t) => Math.round(t * 10000) / 10000;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const MAX_KEYS = 2000;
export const MAX_SHIFT = 0.1;
const bad = (message) => new EngineError('BAD_REQUEST', message);

const ordered = (list, what) => {
  if (!Array.isArray(list) || !list.length || list.length > 100_000) throw bad(`give ${what} as a list in time order`);
  list.forEach((item, i) => { if (!Number.isFinite(item?.t) || item.t < 0 || (i && item.t <= list[i - 1].t)) throw bad(`${what} ${i} needs a time in source seconds after the one before`); });
  return list;
};

/** The mean of each value over `seconds` around each sample. */
const smooth = (samples, keys, seconds) => {
  let lo = 0, hi = 0;
  const sum = Object.fromEntries(keys.map((k) => [k, 0]));
  return samples.map((sample) => {
    while (hi < samples.length && samples[hi].t <= sample.t + seconds / 2) { for (const k of keys) sum[k] += samples[hi][k]; hi++; }
    while (samples[lo].t < sample.t - seconds / 2) { for (const k of keys) sum[k] -= samples[lo][k]; lo++; }
    return {t: sample.t, ...Object.fromEntries(keys.map((k) => [k, sum[k] / (hi - lo)]))};
  });
};

const thin = (keys) => (keys.length <= MAX_KEYS ? keys : keys.filter((_, i) => i % Math.ceil(keys.length / (MAX_KEYS - 1)) === 0 || i === keys.length - 1))
  .map((k) => Object.fromEntries(Object.entries(k).map(([key, v]) => [key, round(v)])));

/** `subjects` [{t, box:{x,y,w,h}}] in fractions of the source, to a focus track that keeps their centre framed. */
export const planFocusTrack = (subjects, {smoothing = 0.8, deadband = 0, cut = Infinity} = {}) => {
  const centres = ordered(subjects, 'subjects').map(({t, box}, i) => {
    if (![box?.x, box?.y, box?.w, box?.h].every((v) => Number.isFinite(v) && v >= 0 && v <= 1) || !box.w || !box.h || box.x + box.w > 1.001 || box.y + box.h > 1.001) throw bad(`subject ${i} needs a box within 0 to 1`);
    return {t, x: box.x + box.w / 2, y: box.y + box.h / 2};
  });
  // A jump further than `cut` is a change of shot: each shot is smoothed on its own, and the frame moves at once.
  const shots = [];
  centres.forEach((c, i) => {
    if (!i || Math.hypot(c.x - centres[i - 1].x, c.y - centres[i - 1].y) > cut) shots.push([]);
    shots.at(-1).push(c);
  });
  const keys = shots.flatMap((shot, i) => {
    let held = shot[0];
    // Movement smaller than `deadband` is the detector's noise, not the subject's: the frame stays put.
    const steady = shot.map((c) => { if (Math.hypot(c.x - held.x, c.y - held.y) >= deadband) held = c; return {t: c.t, x: held.x, y: held.y}; });
    const out = smooth(steady, ['x', 'y'], clamp(smoothing, 0, 10));
    const next = shots[i + 1]?.[0].t;
    return next === undefined || next - 0.001 <= out.at(-1).t ? out : [...out, {...out.at(-1), t: next - 0.001}];
  });
  return thin(keys);
};

/** The boxes a layer keeps, so layout checks can tell when text covers its subject. At most 200, evenly spread. */
export const subjectTrack = (subjects) => {
  const step = Math.max(1, Math.ceil(subjects.length / 200));
  return subjects.filter((_, i) => i % step === 0).map(({t, box}) => ({t: round(t), x: round(box.x), y: round(box.y), w: round(Math.min(box.w, 1 - box.x)), h: round(Math.min(box.h, 1 - box.y))}));
};

/**
 * `motion` [{t, dx, dy}], how far the picture moved since the previous frame as fractions of its width and height, to
 * the shifts that steady it: the difference between the camera's path and that path smoothed.
 */
export const planStabilisation = (motion, {smoothing = 1} = {}) => {
  let x = 0, y = 0;
  const path = ordered(motion, 'motion').map(({t, dx, dy}, i) => {
    if (![dx, dy].every((v) => Number.isFinite(v) && Math.abs(v) <= 1)) throw bad(`motion ${i} needs dx and dy as fractions of the frame`);
    x += dx; y += dy;
    return {t, x, y};
  });
  const steady = smooth(path, ['x', 'y'], clamp(smoothing, 0.1, 10));
  const raw = path.map((p, i) => ({t: p.t, x: steady[i].x - p.x, y: steady[i].y - p.y}));
  const largest = Math.max(...raw.map((k) => Math.max(Math.abs(k.x), Math.abs(k.y))));
  if (largest < 0.001) throw new EngineError('NOTHING_TO_DO', 'the measured motion has no shake to remove');
  const warnings = largest > MAX_SHIFT ? [`shifts over ${MAX_SHIFT} of the frame were limited; some shake stays`] : [];
  return {keys: thin(raw.map((k) => ({t: k.t, x: clamp(k.x, -MAX_SHIFT, MAX_SHIFT), y: clamp(k.y, -MAX_SHIFT, MAX_SHIFT)}))), warnings};
};
