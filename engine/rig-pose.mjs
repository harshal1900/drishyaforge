// Pose runtime: what an actor, prop and camera are doing at a time, as pure functions of the scene. The same scene and
// time always give the same pose. It is 2D keyframe interpolation: no physics, tracking or motion capture.
import {EASINGS} from './schema.mjs';

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, p) => a + (b - a) * p;
const mix = (a, b, p) => ({x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p)});
const RAD = Math.PI / 180;

export const ease = (name, t) => {
  const x = clamp(t);
  const kind = EASINGS.includes(name) ? name : 'easeInOut';
  if (kind === 'linear') return x;
  if (kind === 'easeIn') return x ** 3;
  if (kind === 'easeOut') return 1 - (1 - x) ** 3;
  if (kind === 'spring') return x >= 1 ? 1 : 1 - Math.exp(-7 * x) * Math.cos(9 * x);
  return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
};

/** A stable number from a name, so two actors never breathe or blink in step. */
export const seedOf = (text) => [...String(text)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
export const blinkAt = (t, seed) => ((t + (seed % 997) / 997 * 4) % (3.4 + (seed % 13) / 10)) < 0.13;
export const breathAt = (t, seed) => Math.sin((t + (seed % 101) / 17) * Math.PI * 2 / 3.8);

/** Seconds each action takes when it does not say. */
const DURATIONS = {enter: 1.2, exit: 1.2, walk: 1.5, sit: 0.8, stand: 0.8, reach: 0.6, point: 0.5, gesture: 1.2, headTurn: 0.4, eyeDirection: 0.2, expression: 0.3, hold: 0.3, place: 0.5};
/** How long a reach or point takes to go out and come back; it stays out until `duration` ends. */
const BLEND = 0.35;

const ordered = (actions) => [...(actions ?? [])].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
const span = (a) => ({start: a.at ?? 0, length: a.duration ?? DURATIONS[a.type] ?? 0.6});
const progress = (a, t) => { const {start, length} = span(a); return length <= 0 ? (t >= start ? 1 : 0) : clamp((t - start) / length); };

/** What an actor is left like, to carry from one scene into the next. `offset` is in widths and heights of their box. */
export const restState = () => ({offset: {x: 0, y: 0}, sit: 0, expression: 'neutral', holding: {}, away: false});

/**
 * The lasting part of an actor's state at `t`: where they stand, whether they sit, their face and what they hold.
 * `start` is what the previous scene left behind.
 */
export const persistentState = (actions, actorId, t, start = restState()) => {
  const state = {...restState(), ...start, offset: {...(start.offset ?? {x: 0, y: 0})}, holding: {...(start.holding ?? {})}};
  let walking = 0, stride = 0;
  for (const a of ordered(actions)) {
    if (a.actorId !== actorId || t < (a.at ?? 0)) continue;
    const p = progress(a, t);
    const e = ease(a.easing, p);
    if (a.type === 'enter' || a.type === 'walk' || a.type === 'exit') {
      const here = state.offset;
      const from = a.from ?? (a.type === 'enter' ? {x: -2, y: 0} : here);
      const to = a.to ?? (a.type === 'exit' ? {x: 2, y: 0} : a.type === 'enter' ? {x: 0, y: 0} : here);
      state.offset = mix(from, to, e);
      state.away = a.type === 'exit' && p >= 1;
      if (p < 1) { walking = Math.sign(to.x - from.x) || 1; stride = t - (a.at ?? 0); }
    } else if (a.type === 'sit') state.sit = lerp(state.sit, 1, e);
    else if (a.type === 'stand') state.sit = lerp(state.sit, 0, e);
    else if (a.type === 'expression' && typeof a.expression === 'string') state.expression = a.expression;
    else if (a.type === 'hold' && a.propId && p >= 1) state.holding[a.hand === 'left' ? 'L' : 'R'] = a.propId;
    else if (a.type === 'place' && a.propId && p >= 1) for (const hand of ['L', 'R']) if (state.holding[hand] === a.propId) delete state.holding[hand];
  }
  return {...state, walking, stride};
};

/** Cast ids who have actions or lines in a scene. */
const actorsIn = (scene) => [...new Set([
  ...(scene.actions ?? []).map((a) => a.actorId),
  ...(scene.layers ?? []).filter((l) => l.type === 'character').map((l) => l.actorId ?? l.character),
].filter(Boolean))];

/**
 * Where everyone and everything is left when `sceneId` starts, folded from the earlier scenes of the same set.
 * A change of set (scene.setId) starts fresh: nobody keeps a place in a room they have left.
 */
export const carriedState = (scenes, sceneId) => {
  let actors = {}, props = {}, set;
  for (const scene of scenes) {
    if (scene.setId !== set) { actors = {}; props = {}; set = scene.setId; }
    if (scene.id === sceneId) break;
    for (const id of actorsIn(scene)) {
      const {walking, stride, ...rest} = persistentState(scene.actions, id, scene.duration, actors[id]);
      actors[id] = rest;
    }
    for (const a of ordered(scene.actions)) if (a.type === 'place' && a.propId && a.to) props[a.propId] = a.to;
  }
  return {actors, props};
};

/** The lasting action that is in progress or just done: how far out a reach or point is at `t`, from 0 to 1. */
const held = (a, t) => {
  const {start, length} = span(a);
  if (t < start || t > start + length + BLEND) return 0;
  return ease(a.easing, t > start + length ? 1 - (t - start - length) / BLEND : (t - start) / Math.min(BLEND, length || BLEND));
};

/**
 * Who is speaking at `t`. `lines` are {start, end, speakerId} in scene seconds. A line without a speaker belongs to
 * the scene's speaker. A speaker who is not on screen (a narrator) moves nobody's mouth.
 */
export const speakersAt = (scene, lines, t) => [...new Set((lines ?? [])
  .filter((l) => t >= l.start && t < l.end)
  .map((l) => l.speakerId ?? scene.speakerId)
  .filter(Boolean))];

/**
 * The mouth shape for an actor. Timed cues come first. A cue naming no one belongs to the only person speaking;
 * during overlapping speech only cues that name their speaker are used. Without cues the mouth stays at rest unless
 * an approximate preview was asked for, and that is always flagged: it is not lip-sync.
 */
export const mouthAt = (scene, actorId, speakers, t, {approximate = false} = {}) => {
  const cues = scene.mouthCues ?? [];
  if (!speakers.includes(actorId)) return {viseme: 'rest', approximate: false};
  const mine = cues.filter((c) => (c.actorId ?? c.speakerId) === actorId || (!(c.actorId ?? c.speakerId) && speakers.length === 1));
  if (mine.length) {
    const cue = mine.find((c) => t >= c.start && t < c.end);
    return {viseme: cue?.viseme ?? 'rest', approximate: !!cue?.approximate};
  }
  if (!approximate) return {viseme: 'rest', approximate: false};
  return {viseme: ['rest', 'aa', 'ih', 'oh'][(Math.floor(t * 8) + seedOf(actorId)) % 4], approximate: true};
};

/**
 * Everything one actor is doing at `t`. `lines` as for speakersAt, `carry` from carriedState, `look(name)` turns an
 * action's targetId or propId into a direction from the actor: {x, y} in rig units from the rig's own corner.
 */
export const actorState = ({scene, actorId, t, lines = [], carry, approximate = false, look = () => undefined}) => {
  const seed = seedOf(actorId);
  const lasting = persistentState(scene.actions, actorId, t, carry?.actors?.[actorId]);
  const speakers = speakersAt(scene, lines, t);
  const speaking = speakers.includes(actorId);
  const state = {
    ...lasting, speaking, listeningTo: speaking ? undefined : speakers[0],
    blink: blinkAt(t, seed), breath: breathAt(t, seed), mouth: mouthAt(scene, actorId, speakers, t, {approximate}),
    reach: undefined, point: undefined, gesture: 0, headTurn: 0, eyes: {x: 0, y: 0}, time: t,
  };
  for (const a of ordered(scene.actions)) {
    if (a.actorId !== actorId) continue;
    const weight = held(a, t);
    if (!weight) continue;
    const target = a.target ?? look(a.propId ?? a.targetId);
    if ((a.type === 'reach' || a.type === 'point' || a.type === 'hold' || a.type === 'place') && target) {
      const hand = a.hand === 'left' ? 'L' : a.hand === 'right' ? 'R' : undefined;
      state[a.type === 'point' ? 'point' : 'reach'] = {hand, target, weight};
    } else if (a.type === 'gesture') state.gesture = weight * Math.sin((t - (a.at ?? 0)) * Math.PI * 2);
    else if (a.type === 'headTurn') state.headTurn = weight * clamp(a.amount ?? 1, -1, 1) * 14;
    else if (a.type === 'eyeDirection') {
      const d = a.direction ?? {x: 0, y: 0};
      state.eyes = {x: weight * clamp(d.x, -1, 1), y: weight * clamp(d.y ?? 0, -1, 1)};
    }
  }
  // A listener turns a little towards whoever is talking, and nods now and then; their own actions win.
  if (state.listeningTo && !state.headTurn) {
    const at = look(state.listeningTo);
    if (at) state.eyes = state.eyes.x ? state.eyes : {x: clamp(at.x > (look(actorId)?.x ?? at.x) ? 0.6 : -0.6, -1, 1), y: 0};
    state.headTurn = state.eyes.x * 5 + Math.max(0, Math.sin(t * 2.1 + seed % 7)) ** 8 * 3;
  }
  return state;
};

// 2D affine matrices [a, b, c, d, e, f], as in SVG's matrix().
const IDENTITY = [1, 0, 0, 1, 0, 0];
export const multiply = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export const apply = (m, {x, y}) => ({x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5]});
const local = (x, y, degrees) => [Math.cos(degrees * RAD), Math.sin(degrees * RAD), -Math.sin(degrees * RAD), Math.cos(degrees * RAD), x, y];
const turn = (a, b, p) => a + ((((b - a) % 360) + 540) % 360 - 180) * p;

/** The angle that swings a limb hanging from `matrix`'s child pivot `at` towards a point in rig space. */
const aim = (matrix, at, target) => {
  const [a, b, c, d, e, f] = matrix;
  const det = a * d - b * c || 1;
  const x = (d * (target.x - e) - c * (target.y - f)) / det - at.x;
  const y = (a * (target.y - f) - b * (target.x - e)) / det - at.y;
  return Math.atan2(-x, y) / RAD;
};

/**
 * Place every part of a rig for one state. Returns {parts: [{part, matrix, z}] in drawing order,
 * anchors: {name: {x, y}}, eyes, mouth, expression}, all in rig units.
 */
export const solvePose = (rig, state) => {
  const face = rig.expressions?.[state.expression] ?? {};
  const hand = (asked, target) => asked ?? (target.x < rig.size.width / 2 ? 'L' : 'R');
  const reachHand = state.reach && hand(state.reach.hand, state.reach.target);
  const pointHand = state.point && hand(state.point.hand, state.point.target);
  const swing = state.walking ? Math.sin((state.stride ?? 0) * Math.PI * 2 * 1.6) : 0;
  const matrices = new Map();
  const placed = rig.parts.map((part, index) => {
    const parent = part.parent === undefined ? IDENTITY : matrices.get(part.parent);
    const at = {x: part.at?.x ?? 0, y: part.at?.y ?? 0};
    const role = part.role ?? '';
    const side = role.endsWith('L') ? 'L' : role.endsWith('R') ? 'R' : '';
    const out = side === 'L' ? 1 : -1; // Positive angles swing a hanging left limb outwards.
    let angle = part.rotation ?? 0;
    if (role === 'root') at.y += (rig.sitDrop ?? 0) * state.sit - Math.abs(swing) * 6;
    else if (role === 'torso') { at.y += state.breath * 1.6; angle += state.walking * 3; }
    else if (role === 'head') angle += state.headTurn + (face.headTilt ?? 0) + (state.speaking ? Math.sin(state.time * 5) * 1.5 : 0);
    else if (role.startsWith('upperArm')) {
      angle += out * (6 + state.breath * 1.5) + swing * 22 + (state.speaking ? -out * Math.max(0, Math.sin(state.time * 2.3)) * 6 : 0);
      if (side === 'R') angle -= Math.abs(state.gesture) * 55;
      const aimed = reachHand === side ? state.reach : pointHand === side ? state.point : undefined;
      if (aimed) angle = turn(angle, aim(parent, at, aimed.target), aimed.weight);
    } else if (role.startsWith('lowerArm')) {
      if (side === 'R') angle -= state.gesture * 40;
      const aimed = reachHand === side ? state.reach : pointHand === side ? state.point : undefined;
      if (aimed) angle = turn(angle, 0, aimed.weight);
    } else if (role.startsWith('upperLeg')) angle += out * (state.sit * 70 + swing * 18);
    else if (role.startsWith('lowerLeg')) angle -= out * state.sit * 70;
    else if (role.startsWith('eye')) { at.x += state.eyes.x * 6; at.y += state.eyes.y * 4; }
    else if (role.startsWith('brow')) { at.y += face.browLift ?? 0; angle += (side === 'L' ? face.browL : face.browR) ?? 0; }
    if (part.limits) angle = clamp(angle, part.limits[0], part.limits[1]);
    const matrix = multiply(parent, local(at.x, at.y, angle));
    matrices.set(part.id, matrix);
    return {part, matrix, z: part.z ?? 0, index};
  });
  const anchors = {};
  for (const [name, a] of Object.entries(rig.anchors ?? {})) anchors[name] = apply(matrices.get(a.part), a);
  const eyes = state.blink && rig.eyes?.closed ? 'closed' : face.eyes ?? (rig.eyes?.[state.expression] ? state.expression : 'open');
  const viseme = state.mouth.viseme;
  const mouth = viseme !== 'rest' ? (rig.mouths?.[viseme] ? viseme : 'rest') : face.mouth ?? 'rest';
  return {parts: placed.sort((a, b) => a.z - b.z || a.index - b.index), anchors, eyes, mouth, approximate: state.mouth.approximate};
};

// How close each kind of shot is. An overhead shot is only framing: a 2D set cannot be seen from above.
const SHOTS = {wide: 1, mid: 1.5, close: 2.4, reaction: 2.2, insert: 3, overhead: 1.15};

/**
 * The camera at `t`: {scale, x, y}, x and y being the point of the frame (0 to 1) in the middle of the picture.
 * A key moves there from the previous framing and arrives at its `t`; `cut: true` jumps at `t` instead.
 * A key may name a `focusActor`, found through `where(id)`.
 */
export const cameraAt = (camera, t, where = () => undefined) => {
  const frame = (key, previous) => {
    const scale = key.scale ?? (key.shot ? SHOTS[key.shot] : previous.scale);
    const focus = key.focus ?? (key.focusActor ? where(key.focusActor) : undefined) ?? (key.shot === 'wide' ? {x: 0.5, y: 0.5} : previous);
    return {scale, x: focus.x, y: focus.y};
  };
  let from = frame(camera ?? {}, {scale: 1, x: 0.5, y: 0.5}), since = 0, now = from;
  for (const key of [...(camera?.track ?? [])].sort((a, b) => a.t - b.t)) {
    const to = frame(key, from);
    if (t >= key.t) { from = to; now = to; since = key.t; continue; }
    if (!key.cut) {
      const p = ease(key.easing, (t - since) / (key.t - since));
      now = {scale: lerp(from.scale, to.scale, p), x: lerp(from.x, to.x, p), y: lerp(from.y, to.y, p)};
    }
    break;
  }
  return now;
};

/**
 * CSS transform for a layer at a depth: 1 moves with the actors, less lags behind (background), more leads
 * (foreground). The focus is held inside the frame so the edges of a full-size layer never show.
 */
export const cameraTransform = (view, depth = 1) => {
  const scale = Math.max(1, 1 + (view.scale - 1) * depth);
  const room = (scale - 1) / 2;
  const shift = (v) => clamp((0.5 - v) * scale, -room, room) * 100;
  return {scale, x: shift(view.x), y: shift(view.y)};
};
