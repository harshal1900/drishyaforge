// Moves the things that are timed in scene seconds, beside layers and narration, when a scene is cut or restretched.
import {cameraAt, DURATIONS, persistentState} from './rig-pose.mjs';

const round = (t) => Math.round(t * 1000) / 1000;

/** What these leave behind outlasts them, so it must survive when the time they ran in is cut away. */
const LASTING = new Set(['enter', 'walk', 'exit', 'sit', 'stand', 'anchor', 'release', 'expression', 'hold', 'place', 'give']);
const MOVES = new Set(['enter', 'walk', 'exit']);
const lengthOf = (a) => a.duration ?? DURATIONS[a.type] ?? 0.6;

/**
 * A scene's actions for the stretch from `lo` to `hi`, timed from `lo`. One under way at `lo` plays out what is left
 * of it. One already over keeps only its result, applied at once.
 */
export const sliceActions = (actions, lo, hi, whole) => {
  if (!actions) return actions;
  const ordered = [...actions].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  return ordered.flatMap((action) => {
    const at = action.at ?? 0;
    if (at >= hi - 0.001 && hi < whole - 0.001) return [];
    if (at >= lo) return [{...structuredClone(action), at: round(Math.min(at, hi) - lo)}];
    const left = round(at + lengthOf(action) - lo);
    const out = {...structuredClone(action), at: 0, duration: Math.max(0, left)};
    if (left <= 0) return LASTING.has(action.type) ? [out] : [];
    // A walk already under way carries on from where it had got to. One that never said where it began is left that
    // way, so it starts from whatever the earlier scene left behind.
    if (MOVES.has(action.type) && (action.from || action.type === 'enter')) out.from = persistentState(ordered, action.actorId, lo).offset;
    return [out];
  });
};

/**
 * The camera for a stretch that starts at `lo`. Keys beyond the end stay: a move still under way at the cut looks
 * the same with them.
 */
export const sliceCamera = (camera, lo) => {
  if (!camera?.track?.length || !(lo > 0)) return camera;
  const keys = [...camera.track].sort((a, b) => a.t - b.t);
  const before = keys.filter((k) => k.t <= lo);
  const later = keys.filter((k) => k.t > lo);
  // The framing reached by `lo`: each key changes only what it names.
  const framing = {};
  for (const key of [camera, ...before]) {
    if (key.scale !== undefined) Object.assign(framing, {scale: key.scale, shot: undefined});
    else if (key.shot !== undefined) Object.assign(framing, {shot: key.shot, scale: undefined});
    if (key.focus !== undefined) Object.assign(framing, {focus: key.focus, focusActor: undefined});
    else if (key.focusActor !== undefined) Object.assign(framing, {focusActor: key.focusActor, focus: undefined});
    else if (key.shot === 'wide') Object.assign(framing, {focus: {x: 0.5, y: 0.5}, focusActor: undefined});
  }
  // Part way through a move, the picture is between two framings.
  if (later.length && !later[0].cut) {
    const view = cameraAt(camera, lo);
    Object.assign(framing, {scale: round(view.scale), shot: undefined, focus: {x: round(view.x), y: round(view.y)}, focusActor: undefined});
  }
  const first = Object.fromEntries(Object.entries(framing).filter(([, v]) => v !== undefined));
  return {...camera, track: [{...first, t: 0, cut: true}, ...later.map((k) => ({...k, t: round(k.t - lo)}))]};
};

/** Stretches every action and camera time of a scene by `factor`. */
export const stretchTimes = (scene, factor) => {
  for (const action of scene.actions ?? []) {
    if (action.at !== undefined) action.at = round(action.at * factor);
    action.duration = round(lengthOf(action) * factor);
  }
  for (const key of scene.camera?.track ?? []) key.t = round(key.t * factor);
  for (const layer of scene.layers ?? []) for (const key of ['at', 'duration']) if (layer.motion?.[key] !== undefined) layer.motion[key] = round(layer.motion[key] * factor);
};

/** A character layer's `motion` counts from the layer's start, which has just moved on by `cut` seconds. */
export const trimMotion = (layer, cut) => {
  const {motion} = layer;
  if (!motion) return;
  const at = (motion.at ?? 0) - cut;
  if (at >= 0) { if (motion.at !== undefined) motion.at = round(at); return; }
  if (motion.duration === undefined) { motion.at = 0; return; }
  const left = round(Math.max(0, at + motion.duration));
  if (!left && !LASTING.has(motion.channel)) delete layer.motion;
  else Object.assign(motion, {at: 0, duration: left});
};
