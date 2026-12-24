// Every change to a project is a list of these small operations, so a proposal can be shown before it is
// applied, and a person, an agent and an application edit in exactly the same way. Source files are never touched.
import {cutNarration, freshenTake, splitNarration, trimNarration} from './narration-edit.mjs';
import {isRamped, shiftRamp, sourceSeconds} from './ramp.mjs';
import {sliceActions, sliceCamera, stretchTimes, trimMotion} from './retime.mjs';
import {assertValid, EngineError, FORMATS} from './schema.mjs';
import {STYLED_LAYER_TYPES} from './style.mjs';
import {sourceRange} from './timing.mjs';

const round = (t) => Math.round(t * 1000) / 1000;
const fail = (message) => { throw new EngineError('OP_INVALID', message); };

const sceneAt = (doc, id) => {
  const index = doc.timeline.scenes.findIndex((s) => s.id === id);
  if (index < 0) fail(`no scene "${id}"`);
  return {index, scene: doc.timeline.scenes[index]};
};
const itemAt = (list, id, what) => {
  const index = list.findIndex((x) => x.id === id);
  if (index < 0) fail(`no ${what} "${id}"`);
  return index;
};
const insert = (list, item, index) => list.splice(index === undefined ? list.length : Math.max(0, Math.min(list.length, index)), 0, item);
const layerAt = (doc, sceneId, layerId) => {
  const {scene} = sceneAt(doc, sceneId);
  return {scene, layer: (scene.layers ?? [])[itemAt(scene.layers ?? [], layerId, 'layer')]};
};
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
/** Shallow merge of a patch; `null` removes a key. The id cannot change. */
const patch = (target, changes) => {
  for (const [key, value] of Object.entries(changes ?? {})) {
    if (key === 'id' || FORBIDDEN.has(key)) continue;
    if (value === null) delete target[key]; else target[key] = value;
  }
};
/** Merges into a nested object, dropping it when nothing is left in it. */
const patchChild = (parent, key, changes) => {
  if (changes === null) { delete parent[key]; return; }
  if (changes === undefined) return;
  const next = {...parent[key]};
  patch(next, changes);
  if (Object.keys(next).length) parent[key] = next; else delete parent[key];
};
/** Returns ids that are free in the document, remembering the ones already handed out. */
const idMaker = (doc) => {
  const used = new Set([...doc.timeline.scenes.flatMap((s) => [s.id, ...(s.layers ?? []).map((l) => l.id), ...(s.narration ?? []).map((n) => n.id)]), ...doc.audio.music.map((t) => t.id), ...doc.audio.sfx.map((t) => t.id)]);
  return (base) => {
    for (let n = 2; ; n++) {
      const id = `${base.slice(0, 58)}-${n}`;
      if (!used.has(id)) { used.add(id); return id; }
    }
  };
};
const freshId = (doc, base) => idMaker(doc)(base);

/**
 * The layers of a scene as they appear between `lo` and `hi` seconds, timed from `lo`, with each clip's source
 * position carried forward. An animation or sound fade belonging to a removed end goes with it.
 */
const sliceLayers = (layers, sceneSeconds, lo, hi) => (layers ?? []).flatMap((layer) => {
  const start = layer.at ?? 0;
  const length = layer.duration ?? sceneSeconds - start;
  const from = Math.max(start, lo), to = Math.min(start + length, hi);
  if (to - from < 0.05) return [];
  const out = structuredClone(layer);
  out.at = round(from - lo);
  if (layer.duration !== undefined) out.duration = round(to - from);
  if (from > start) {
    if (layer.type === 'video' && layer.freezeAt === undefined) out.in = round((layer.in ?? 0) + sourceSeconds(layer, from - start));
    if (layer.ramp) out.ramp = shiftRamp(layer.ramp, from - start);
    trimMotion(out, from - start);
    if (layer.zoom) out.zoom = layer.zoom.map((k) => ({...k, t: round(k.t - (from - start))}));
    delete out.enter;
    delete out.fadeIn;
  }
  if (to < start + length) {
    delete out.exit;
    delete out.fadeOut;
  }
  return [out];
});

/** Mouth cues are in scene time, like the lines they were made from. */
const sliceMouth = (scene, lo, hi) => {
  if (!scene.mouthCues) return;
  scene.mouthCues = scene.mouthCues.map((c) => ({...c, start: round(Math.max(c.start, lo) - lo), end: round(Math.min(c.end, hi) - lo)})).filter((c) => c.end > c.start);
};

/** Retimes a scene's actions and camera for the stretch from `lo` to `hi` of its `whole` seconds. */
const sliceDirection = (scene, lo, hi, whole) => {
  if (scene.actions) scene.actions = sliceActions(scene.actions, lo, hi, whole);
  if (scene.camera) scene.camera = sliceCamera(scene.camera, lo);
};

/** A legacy layer's timing counts lines from the start of its scene, so its scene keeps its start. */
const keepsStart = (scene) => { if ((scene.layers ?? []).some((l) => l.type === 'legacy')) fail(`scene "${scene.id}" is drawn by a legacy template and cannot be cut at its start or split; shorten its end or edit its lines`); };

/** Cuts a scene at `at` seconds into two. */
const split = (doc, sceneId, at, newId) => {
  const {index, scene} = sceneAt(doc, sceneId);
  keepsStart(scene);
  if (!(at > 0.1 && at < scene.duration - 0.1)) fail(`split point must be inside scene "${sceneId}"`);
  const whole = scene.duration;
  const second = structuredClone(scene);
  second.id = newId ?? freshId(doc, scene.id);
  delete second.transitionIn;
  scene.duration = round(at);
  second.duration = round(whole - at);
  second.layers = sliceLayers(scene.layers, whole, at, whole).map((l) => ({...l, id: `${l.id}-${second.id}`.slice(0, 64)}));
  scene.layers = sliceLayers(scene.layers, whole, 0, at);
  const lines = splitNarration(scene.narration, whole, at, {newId: (id) => `${id}-${second.id}`.slice(0, 64), assets: doc.assets, transcripts: doc.transcripts});
  sliceMouth(second, at, whole);
  sliceMouth(scene, 0, at);
  sliceDirection(second, at, whole, whole);
  sliceDirection(scene, 0, at, whole);
  scene.narration = lines.first;
  second.narration = lines.second;
  doc.timeline.scenes.splice(index + 1, 0, second);
  return second;
};

/**
 * Ramps one clip from `from` to `to` over its scene, which is retimed so the same source plays. The change is continuous
 * (`layer.ramp`). With `steps` the scene is instead split into that many constant-speed scenes.
 */
const speedRamp = (doc, {sceneId, from = 1, to, steps}) => {
  const {scene} = sceneAt(doc, sceneId);
  const videos = (scene.layers ?? []).filter((l) => l.type === 'video');
  if (videos.length !== 1 || videos[0].freezeAt !== undefined || videos[0].at || videos[0].duration !== undefined || scene.narration?.length) fail('a speed ramp needs a scene with one full-length moving clip and no narration');
  if (videos[0].ramp) fail('the clip already has a ramp; change its ramp keys, or remove them first');
  if (![from, to].every((v) => Number.isFinite(v) && v >= 0.25 && v <= 4) || (steps !== undefined && (!Number.isInteger(steps) || steps < 2 || steps > 12))) fail('speeds are 0.25 to 4 and steps 2 to 12');
  const base = videos[0].speed ?? 1;
  if (steps === undefined) {
    // The speed averages (from + to) / 2 over the ease, so this length plays exactly the source the scene played.
    const whole = scene.duration, duration = round((whole * base * 2) / (from + to));
    stretchTimes(scene, duration / whole);
    for (const layer of scene.layers ?? []) {
      for (const key of ['at', 'duration']) if (layer[key] !== undefined) layer[key] = round(layer[key] * (duration / whole));
      if (layer.type !== 'video') continue;
      delete layer.speed;
      layer.ramp = [{t: 0, speed: from}, {t: duration, speed: to}];
    }
    scene.duration = duration;
    return;
  }
  const length = round(scene.duration / steps);
  if (length < 0.2) fail('the scene is too short for that many steps');
  const ids = [sceneId];
  for (let i = 1; i < steps; i++) {
    const fresh = freshId(doc, `${sceneId}-ramp`);
    split(doc, ids.at(-1), length, fresh);
    ids.push(fresh);
  }
  for (const [i, id] of ids.entries()) {
    const part = sceneAt(doc, id).scene;
    const speed = round(from + ((to - from) * i) / (steps - 1));
    const stretch = base / speed;
    part.duration = round(part.duration * stretch);
    stretchTimes(part, stretch);
    for (const layer of part.layers ?? []) {
      if (layer.type === 'video') layer.speed = speed;
      for (const key of ['at', 'duration']) if (layer[key] !== undefined) layer[key] = round(layer[key] * stretch);
    }
  }
};

/** Keeps only `from` to `to` seconds of a scene. Ids stay; narration is lost only with `allowRemoval`. */
const trim = (doc, {sceneId, from = 0, to, allowRemoval = false}) => {
  const {scene} = sceneAt(doc, sceneId);
  const whole = scene.duration;
  const end = to ?? whole;
  if (!(Number.isFinite(from) && Number.isFinite(end) && from >= 0 && end <= whole + 0.001 && end - from >= 0.1)) fail(`trim needs 0 <= from < to <= ${whole}`);
  if (from > 0) keepsStart(scene);
  scene.narration = trimNarration(scene.narration, whole, from, end, {allowRemoval: allowRemoval === true, assets: doc.assets, transcripts: doc.transcripts}).lines;
  sliceMouth(scene, from, end);
  sliceDirection(scene, from, end, whole);
  scene.layers = sliceLayers(scene.layers, whole, from, end);
  scene.duration = round(end - from);
};

/**
 * Jump cuts: removes ranges of source time from the scene that shows `assetId` (silences, fillers, mistakes).
 * Each kept stretch becomes its own scene, so it can be reviewed, trimmed or restored. Voice and picture stay together.
 */
const cutRanges = (doc, {sceneId, layerId, ranges}) => {
  const {index, scene} = sceneAt(doc, sceneId);
  const layer = (scene.layers ?? [])[itemAt(scene.layers ?? [], layerId, 'layer')];
  keepsStart(scene);
  if (layer.type !== 'video' || layer.freezeAt !== undefined) fail('jump cuts need a playing video layer');
  if (!Array.isArray(ranges) || !ranges.length || !ranges.every((r) => Number.isFinite(r.from) && Number.isFinite(r.to) && r.to > r.from)) fail('ranges need from and to in source seconds');
  if (isRamped(layer)) fail('remove the speed ramp before cutting this clip by source ranges');
  const {from, to} = sourceRange(scene, layer);
  const speed = layer.speed ?? 1;
  const kept = [];
  let cursor = from;
  for (const r of [...ranges].sort((a, b) => a.from - b.from)) {
    if (r.from > cursor) kept.push([cursor, Math.min(r.from, to)]);
    cursor = Math.max(cursor, r.to);
  }
  if (cursor < to) kept.push([cursor, to]);
  const pieces = kept.filter(([a, b]) => b - a >= 0.2);
  if (!pieces.length) fail('those ranges would remove the whole clip');
  const scenes = pieces.map(([a, b], i) => {
    const piece = structuredClone(scene);
    const duration = round((b - a) / speed);
    if (i) {
      piece.id = freshId(doc, `${scene.id}-cut${i}`);
      delete piece.transitionIn;
    }
    piece.duration = duration;
    // Actions and the camera follow the picture they were placed over.
    const lo = round((layer.at ?? 0) + (a - from) / speed);
    sliceDirection(piece, lo, lo + duration, scene.duration);
    piece.layers = piece.layers.map((l) => {
      const out = {...l, ...(i ? {id: `${l.id}-c${i}`.slice(0, 64)} : {})};
      if (l.id === layerId) { out.in = round(a); out.at = 0; delete out.duration; return out; }
      if ((out.at ?? 0) >= duration) return null;
      if (out.duration !== undefined) out.duration = Math.min(out.duration, round(duration - (out.at ?? 0)));
      return out;
    }).filter(Boolean);
    return piece;
  });
  const narration = cutNarration(scene.narration, scene.duration, scenes.map((s) => s.duration), {assets: doc.assets, transcripts: doc.transcripts});
  let cutAt = 0;
  for (const piece of scenes) sliceMouth(piece, cutAt, (cutAt = round(cutAt + piece.duration)));
  for (const [i, piece] of scenes.entries()) piece.narration = narration[i];
  doc.timeline.scenes.splice(index, 1, ...scenes);
};

const trackAt = (doc, id) => {
  const tracks = doc.audio.tracks ?? [], index = tracks.findIndex((t) => t.id === id);
  if (index < 0) fail(`no track "${id}"`);
  return {index, track: tracks[index]};
};

export const OPERATIONS = {
  speedRamp,
  updateBrief: (doc, {changes}) => patch(doc.brief, changes),
  setCast: (doc, {cast}) => { doc.cast = structuredClone(cast); },
  /** What one cast member wears in one scene; null goes back to the cast's own outfit. */
  setWardrobe: (doc, {sceneId, castId, name}) => {
    const {scene} = sceneAt(doc, sceneId);
    if (!(doc.cast ?? []).some((m) => m.id === castId)) fail(`"${castId}" is not in the cast`);
    if (name !== null && typeof name !== 'string') fail('name the outfit, or give null to go back to the usual one');
    const wardrobe = {...scene.wardrobe};
    if (name === null) delete wardrobe[castId]; else wardrobe[castId] = name;
    if (Object.keys(wardrobe).length) scene.wardrobe = wardrobe; else delete scene.wardrobe;
  },
  setCharacters: (doc, {characters}) => { doc.characters = structuredClone(characters); },
  setSets: (doc, {sets}) => { doc.sets = structuredClone(sets); },
  setStoryboard: (doc, {storyboard}) => { doc.storyboard = structuredClone(storyboard); },
  setResearch: (doc, {research}) => { doc.research = structuredClone(research); },
  setContinuity: (doc, {continuity}) => { doc.continuity = structuredClone(continuity); },
  addTrack: (doc, {track}) => { (doc.audio.tracks ??= []).push(structuredClone(track)); },
  updateTrack: (doc, {trackId, changes}) => {
    if (changes?.id !== undefined) fail('a track keeps its id');
    patch(trackAt(doc, trackId).track, changes);
  },
  removeTrack: (doc, {trackId}) => { doc.audio.tracks.splice(trackAt(doc, trackId).index, 1); },
  /** Beat markers of one sound file, in seconds of the file; null removes them. */
  setBeats: (doc, {assetId, beats}) => {
    const others = (doc.audio.beats ?? []).filter((b) => b.assetId !== assetId);
    doc.audio.beats = beats ? [...others, {...structuredClone(beats), assetId}] : others;
  },
  addScene: (doc, {scene, index}) => insert(doc.timeline.scenes, {layers: [], narration: [], ...structuredClone(scene)}, index),
  removeScene: (doc, {sceneId}) => doc.timeline.scenes.splice(sceneAt(doc, sceneId).index, 1),
  moveScene: (doc, {sceneId, index}) => {
    const [scene] = doc.timeline.scenes.splice(sceneAt(doc, sceneId).index, 1);
    insert(doc.timeline.scenes, scene, index);
  },
  updateScene: (doc, {sceneId, changes}) => {
    if (changes?.layers || changes?.narration) fail('change layers and narration with their own operations');
    const {scene} = sceneAt(doc, sceneId);
    const before = scene.duration;
    patch(scene, changes);
    // A shorter scene loses the actions that would start after its end, as trimming it does.
    if (scene.duration < before && !changes?.actions && scene.actions) scene.actions = sliceActions(scene.actions, 0, scene.duration, before);
  },
  splitScene: (doc, {sceneId, at, newId}) => split(doc, sceneId, at, newId),
  trimScene: trim,
  duplicateScene: (doc, {sceneId, newId, index}) => {
    const {index: at, scene} = sceneAt(doc, sceneId);
    const id = idMaker(doc);
    const copy = structuredClone(scene);
    copy.id = newId ?? id(scene.id);
    copy.layers = (copy.layers ?? []).map((l) => ({...l, id: id(l.id)}));
    copy.narration = (copy.narration ?? []).map((n) => ({...n, id: id(n.id)}));
    insert(doc.timeline.scenes, copy, index ?? at + 1);
  },
  duplicateLayer: (doc, {sceneId, layerId, newId, toSceneId}) => {
    const {layers = []} = sceneAt(doc, sceneId).scene;
    const at = itemAt(layers, layerId, 'layer');
    const copy = {...structuredClone(layers[at]), id: newId ?? freshId(doc, layerId)};
    if (toSceneId === undefined || toSceneId === sceneId) return void layers.splice(at + 1, 0, copy);
    const target = sceneAt(doc, toSceneId).scene;
    // In a shorter scene the copy starts inside it.
    if ((copy.at ?? 0) >= target.duration) copy.at = 0;
    (target.layers ??= []).push(copy);
  },
  cutSourceRanges: cutRanges,
  addLayer: (doc, {sceneId, layer, index}) => insert((sceneAt(doc, sceneId).scene.layers ??= []), structuredClone(layer), index),
  updateLayer: (doc, {sceneId, layerId, changes}) => {
    const {layers = []} = sceneAt(doc, sceneId).scene;
    patch(layers[itemAt(layers, layerId, 'layer')], changes);
  },
  removeLayer: (doc, {sceneId, layerId}) => {
    const {layers = []} = sceneAt(doc, sceneId).scene;
    layers.splice(itemAt(layers, layerId, 'layer'), 1);
  },
  moveLayer: (doc, {sceneId, layerId, index}) => {
    const {layers = []} = sceneAt(doc, sceneId).scene;
    const [layer] = layers.splice(itemAt(layers, layerId, 'layer'), 1);
    insert(layers, layer, index);
  },
  setNarration: (doc, {sceneId, lines}) => {
    const {scene} = sceneAt(doc, sceneId);
    const old = new Map((scene.narration ?? []).map((n) => [n.id, n]));
    scene.narration = structuredClone(lines ?? []).map((n) => freshenTake(old.get(n.id), n));
  },
  updateNarration: (doc, {sceneId, lineId, changes}) => {
    const {narration = []} = sceneAt(doc, sceneId).scene;
    const line = narration[itemAt(narration, lineId, 'narration line')];
    const old = {...line};
    patch(line, changes);
    freshenTake(old, line);
  },
  addAudio: (doc, {track, item}) => {
    if (!['music', 'sfx'].includes(track)) fail('track must be music or sfx');
    doc.audio[track].push(structuredClone(item));
  },
  updateAudio: (doc, {track, id, changes}) => {
    if (!['music', 'sfx'].includes(track)) fail('track must be music or sfx');
    patch(doc.audio[track][itemAt(doc.audio[track], id, track)], changes);
  },
  removeAudio: (doc, {track, id}) => {
    if (!['music', 'sfx'].includes(track)) fail('track must be music or sfx');
    doc.audio[track].splice(itemAt(doc.audio[track], id, track), 1);
  },
  updateMix: (doc, {changes}) => patch(doc.audio.mix, changes),
  setTranscript: (doc, {assetId, segments, source = 'manual'}) => {
    if (!doc.assets.some((a) => a.id === assetId)) fail(`no asset "${assetId}"`);
    doc.transcripts[assetId] = {source, segments: structuredClone(segments)};
  },
  updateTranscriptSegment: (doc, {assetId, index, changes}) => {
    const segment = Object.hasOwn(doc.transcripts, assetId) ? doc.transcripts[assetId].segments[index] : undefined;
    if (!segment) fail(`no transcript segment ${index} for asset "${assetId}"`);
    if (Object.keys(changes ?? {}).some((k) => !['text', 'start', 'end'].includes(k))) fail('a segment change may hold text, start and end');
    patch(segment, changes);
    // Word timings describe the old text or times, and captions would keep reading them.
    delete segment.words;
  },
  setTextStyle: (doc, {sceneId, layerId, style}) => {
    const {layer} = layerAt(doc, sceneId, layerId);
    if (!STYLED_LAYER_TYPES.includes(layer.type)) fail(`a ${layer.type} layer has no type settings`);
    if (style === undefined) fail('give style, or null to clear it');
    patchChild(layer, 'style', style);
  },
  setCaptionStyle: (doc, {changes}) => patchChild(doc.brief, 'captions', changes ?? fail('give changes')),
  /** Position, size, angle and cropping. With `format`, only that shape changes. */
  setTransform: (doc, {sceneId, layerId, format, ...changes}) => {
    const {layer} = layerAt(doc, sceneId, layerId);
    const allowed = format === undefined ? ['box', 'crop', 'focus', 'scale', 'rotation', 'opacity', 'fit'] : ['box', 'crop', 'focus', 'scale', 'rotation'];
    const extra = Object.keys(changes).find((k) => !allowed.includes(k));
    if (extra) fail(`"${extra}" cannot be set here`);
    if (format === undefined) return patch(layer, changes);
    if (!FORMATS.includes(format)) fail(`unknown format "${format}"`);
    const formats = {...layer.formats};
    patchChild(formats, format, changes);
    if (Object.keys(formats).length) layer.formats = formats; else delete layer.formats;
  },
  /** Holds the picture the clip shows `at` seconds into the scene; `null` plays it again. */
  freezeFrame: (doc, {sceneId, layerId, at}) => {
    const {scene, layer} = layerAt(doc, sceneId, layerId);
    if (layer.type !== 'video') fail('only a video layer can be frozen');
    if (at === null) { delete layer.freezeAt; return; }
    const start = layer.at ?? 0;
    const end = start + (layer.duration ?? scene.duration - start);
    if (!(Number.isFinite(at) && at >= start && at <= end)) fail(`choose a time while the clip is shown, ${start} to ${round(end)}`);
    layer.freezeAt = round((layer.in ?? 0) + sourceSeconds(layer, at - start));
  },
  setZoom: (doc, {sceneId, layerId, keys}) => {
    const {layer} = layerAt(doc, sceneId, layerId);
    if (!['video', 'image', 'logo'].includes(layer.type)) fail('zoom keys apply to pictures and clips');
    if (keys === null || (Array.isArray(keys) && !keys.length)) delete layer.zoom;
    else if (Array.isArray(keys)) layer.zoom = structuredClone(keys);
    else fail('keys must be a list, or null');
  },
  /** Changes only what is given in `enter` and `exit`; `null` removes that animation. */
  setAnimation: (doc, {sceneId, layerId, enter, exit}) => {
    const {layer} = layerAt(doc, sceneId, layerId);
    if (enter === undefined && exit === undefined) fail('give enter or exit');
    for (const [key, changes] of [['enter', enter], ['exit', exit]]) {
      patchChild(layer, key, changes);
      if (layer[key] && !layer[key].type) fail(`${key} needs a type`);
    }
  },
  setTransition: (doc, {sceneId, type, seconds, audio}) => {
    const {scene} = sceneAt(doc, sceneId);
    if (type === null || type === 'cut') { delete scene.transitionIn; return; }
    if (type === undefined && !scene.transitionIn) fail('give a transition type');
    patchChild(scene, 'transitionIn', Object.fromEntries(Object.entries({type, seconds, audio}).filter(([, v]) => v !== undefined)));
  },
  setExport: (doc, {resolution, fps, sizes, stems}) => {
    if ([resolution, fps, sizes, stems].every((v) => v === undefined)) fail('give resolution, fps, sizes or stems');
    for (const [key, value] of Object.entries({resolution, sizes, stems})) if (value !== undefined) patchChild(doc.brief, 'export', {[key]: value});
    if (fps !== undefined) doc.timeline.fps = fps;
  },
  addAsset: (doc, {asset}) => {
    if (doc.assets.some((a) => a.id === asset.id)) fail(`asset "${asset.id}" already exists`);
    doc.assets.push(structuredClone(asset));
  },
};

/** Operations a client or model may send. Assets enter only through import, which checks the file and its rights. */
export const CLIENT_OPERATIONS = Object.keys(OPERATIONS).filter((name) => name !== 'addAsset');

/** Returns a new, validated document; the given one is left alone. All operations apply, or none. */
export const applyOps = (doc, ops) => {
  if (!Array.isArray(ops) || !ops.length || ops.length > 500) throw new EngineError('OP_INVALID', 'give a list of 1 to 500 operations');
  const next = structuredClone(doc);
  for (const [i, operation] of ops.entries()) {
    const {op, ...args} = operation ?? {};
    if (!Object.hasOwn(OPERATIONS, op)) throw new EngineError('OP_UNKNOWN', `operation ${i}: unknown "${op}"`);
    try { OPERATIONS[op](next, args); } catch (error) {
      if (error instanceof EngineError) throw new EngineError(error.code, `operation ${i} (${op}): ${error.message}`);
      throw new EngineError('OP_INVALID', `operation ${i} (${op}): arguments are missing or wrong`);
    }
  }
  return assertValid(next);
};

/** A short, readable account of what differs, for review before a change is applied. */
export const diffDocuments = (before, after) => {
  const scenes = (d) => new Map(d.timeline.scenes.map((s, i) => [s.id, {s, i}]));
  const a = scenes(before), b = scenes(after), changes = [];
  for (const [id, {s, i}] of b) {
    if (!a.has(id)) changes.push({kind: 'added', sceneId: id, after: s});
    else if (JSON.stringify(a.get(id).s) !== JSON.stringify(s)) changes.push({kind: 'changed', sceneId: id, before: a.get(id).s, after: s});
    else if (a.get(id).i !== i) changes.push({kind: 'moved', sceneId: id, from: a.get(id).i, to: i});
  }
  for (const [id, {s}] of a) if (!b.has(id)) changes.push({kind: 'removed', sceneId: id, before: s});
  for (const key of ['brief', 'audio', 'transcripts', 'assets']) if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) changes.push({kind: 'changed', section: key});
  return changes;
};
