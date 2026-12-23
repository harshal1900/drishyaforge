// Every change to a project is a list of these small operations, so a proposal can be shown before it is
// applied, and a person, an agent and the web studio edit in exactly the same way. Source files are never touched.
import {assertValid, EngineError} from './schema.mjs';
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
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
/** Shallow merge of a patch; `null` removes a key. The id cannot change. */
const patch = (target, changes) => {
  for (const [key, value] of Object.entries(changes ?? {})) {
    if (key === 'id' || FORBIDDEN.has(key)) continue;
    if (value === null) delete target[key]; else target[key] = value;
  }
};
const freshId = (doc, base) => {
  const used = new Set(doc.timeline.scenes.flatMap((s) => [s.id, ...(s.layers ?? []).map((l) => l.id), ...(s.narration ?? []).map((n) => n.id)]));
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
};

/** Cuts a scene at `at` seconds into two, carrying each layer's source position across the cut. */
const split = (doc, sceneId, at, newId) => {
  const {index, scene} = sceneAt(doc, sceneId);
  if (!(at > 0.1 && at < scene.duration - 0.1)) fail(`split point must be inside scene "${sceneId}"`);
  const second = structuredClone(scene);
  second.id = newId ?? freshId(doc, scene.id);
  delete second.transitionIn;
  scene.duration = round(at);
  second.duration = round(second.duration - at);
  const half = (layers, isSecond) => (layers ?? []).flatMap((layer) => {
    const start = layer.at ?? 0;
    const length = layer.duration ?? scene.duration + second.duration - start;
    const [lo, hi] = isSecond ? [at, at + second.duration] : [0, at];
    const from = Math.max(start, lo), to = Math.min(start + length, hi);
    if (to - from < 0.05) return [];
    const out = structuredClone(layer);
    out.at = round(from - lo);
    if (layer.duration !== undefined) out.duration = round(to - from);
    if (isSecond) {
      out.id = `${layer.id}-${second.id}`.slice(0, 64);
      if (layer.type === 'video' && layer.freezeAt === undefined) out.in = round((layer.in ?? 0) + (from - start) * (layer.speed ?? 1));
      delete out.enter;
    } else delete out.exit;
    return [out];
  });
  const layers = scene.layers;
  scene.layers = half(layers, false);
  second.layers = half(layers, true);
  const lines = (scene.narration ?? []).map((n) => ({...n}));
  scene.narration = lines.filter((n) => (n.at ?? 0) < at);
  second.narration = lines.filter((n) => (n.at ?? 0) >= at).map((n) => ({...n, at: round(n.at - at)}));
  doc.timeline.scenes.splice(index + 1, 0, second);
  return second;
};

/**
 * Jump cuts: removes ranges of source time from the scene that shows `assetId` (silences, fillers, mistakes).
 * Each kept stretch becomes its own scene, so it can be reviewed, trimmed or restored. Voice and picture stay together.
 */
const cutRanges = (doc, {sceneId, layerId, ranges}) => {
  const {index, scene} = sceneAt(doc, sceneId);
  const layer = (scene.layers ?? [])[itemAt(scene.layers ?? [], layerId, 'layer')];
  if (layer.type !== 'video' || layer.freezeAt !== undefined) fail('jump cuts need a playing video layer');
  if (!Array.isArray(ranges) || !ranges.length || !ranges.every((r) => Number.isFinite(r.from) && Number.isFinite(r.to) && r.to > r.from)) fail('ranges need from and to in source seconds');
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
      piece.narration = [];
    }
    piece.duration = duration;
    piece.layers = piece.layers.map((l) => {
      const out = {...l, ...(i ? {id: `${l.id}-c${i}`.slice(0, 64)} : {})};
      if (l.id === layerId) { out.in = round(a); out.at = 0; delete out.duration; return out; }
      if ((out.at ?? 0) >= duration) return null;
      if (out.duration !== undefined) out.duration = Math.min(out.duration, round(duration - (out.at ?? 0)));
      return out;
    }).filter(Boolean);
    return piece;
  });
  doc.timeline.scenes.splice(index, 1, ...scenes);
};

export const OPERATIONS = {
  updateBrief: (doc, {changes}) => patch(doc.brief, changes),
  addScene: (doc, {scene, index}) => insert(doc.timeline.scenes, {layers: [], narration: [], ...structuredClone(scene)}, index),
  removeScene: (doc, {sceneId}) => doc.timeline.scenes.splice(sceneAt(doc, sceneId).index, 1),
  moveScene: (doc, {sceneId, index}) => {
    const [scene] = doc.timeline.scenes.splice(sceneAt(doc, sceneId).index, 1);
    insert(doc.timeline.scenes, scene, index);
  },
  updateScene: (doc, {sceneId, changes}) => {
    if (changes?.layers || changes?.narration) fail('change layers and narration with their own operations');
    patch(sceneAt(doc, sceneId).scene, changes);
  },
  splitScene: (doc, {sceneId, at, newId}) => split(doc, sceneId, at, newId),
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
  setNarration: (doc, {sceneId, lines}) => { sceneAt(doc, sceneId).scene.narration = structuredClone(lines ?? []); },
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
