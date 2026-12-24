// Real subject motion (pouring, rising steam, turning, opening) from a video model, described by generic intents so
// no genre or story is built in. A layer that asks for it holds `generatedMotion: {intent, description?}` on the still
// until a clip is put there. A camera pan or zoom is never offered as that motion, and a final render refuses a
// request that was not fulfilled, so a still cannot pass for generated footage.
import {applyOps} from './ops.mjs';
import {EngineError} from './schema.mjs';
import {generatorFromEnv} from './providers/generators.mjs';

export const MOTION_INTENTS = {
  ambient: 'gentle natural movement of the subject and its surroundings, such as light, surface detail and air',
  turn: 'the subject slowly turns, showing its shape and depth',
  pour: 'liquid or granules pour onto or into the subject',
  fall: 'pieces fall into the frame and come to rest',
  rise: 'steam, vapour or smoke rises from the subject',
  splash: 'liquid splashes around the subject',
  flow: 'liquid, fabric or material flows and ripples',
  open: 'the subject opens, unwraps or separates to show what is inside',
  handle: 'a hand reaches in and picks up or uses the subject',
  custom: '',
};

const bad = (message) => { throw new EngineError('BAD_REQUEST', message); };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clean = (s) => String(s ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim();

export const motionPrompt = ({intent, description, subject, fromStill}) => {
  const what = clean(description);
  if (intent === 'custom' && !what) bad('a custom motion needs a description of what moves and how');
  return [what || clean(subject), MOTION_INTENTS[intent] && `Motion: ${MOTION_INTENTS[intent]}.`,
    fromStill ? 'Keep the shape, colours, labels and proportions of what is in the picture unchanged; add no text, logos or new objects.' : 'No text or logos.',
  ].filter(Boolean).join(' ').slice(0, 2000);
};

/** What is configured to make motion, or why nothing is. Sends nothing. */
export const motionProvider = (env, {fromStill = true} = {}) => {
  let adapter = null, reason;
  try { adapter = generatorFromEnv('video', env); } catch (error) { reason = error.message; }
  if (adapter && !adapter.inputs.includes(fromStill ? 'image' : 'text')) {
    reason = `${adapter.id} is not set up to make video from ${fromStill ? 'a picture' : 'words alone'}`;
    adapter = null;
  }
  return adapter ? {available: true, provider: adapter.id, model: adapter.model, seconds: adapter.seconds}
    : {available: false, message: `No video model can make this motion here: ${reason ?? 'no video provider is configured (docs/VIDEO_GENERATION.md)'}. The still is not animated in its place; supply a filmed clip, configure a provider, or remove the request.`};
};

const find = (doc, sceneId, layerId) => {
  const scene = doc.timeline.scenes.find((s) => s.id === sceneId) ?? bad(`there is no scene "${sceneId}"`);
  if (layerId === undefined) return {scene};
  const index = (scene.layers ?? []).findIndex((l) => l.id === layerId);
  if (index < 0) bad(`scene "${sceneId}" has no layer "${layerId}"`);
  return {scene, layer: scene.layers[index], index};
};

/**
 * From a still (`layerId` of a picture) or from words alone (`sceneId` and `description`). Returns
 * {intent, request, ops, provider}: `ops` records the wish on the still; `request` is what to hand to generation
 * (media estimate, then generate with consent and the accepted price). Nothing is sent from here.
 */
export const planMotion = (doc, {sceneId, layerId, intent = 'ambient', description, seconds, aspect} = {}, {env = process.env} = {}) => {
  if (!Object.hasOwn(MOTION_INTENTS, intent)) bad(`intent must be one of: ${Object.keys(MOTION_INTENTS).join(', ')}`);
  const {scene, layer} = find(doc, sceneId, layerId);
  if (layer && layer.type !== 'image') bad('motion is made from a picture layer; give a sceneId alone to make it from words');
  if (!layer && !clean(description)) bad('describe what should be seen, or name a picture layer');
  const provider = motionProvider(env, {fromStill: !!layer});
  const wanted = seconds ?? (layer?.duration ?? scene.duration - (layer?.at ?? 0));
  const {min = 1, max = 30} = provider.seconds ?? {};
  const shape = aspect ?? doc.brief.formats[0];
  const warnings = [];
  if (wanted > max) warnings.push(`the model makes at most ${max}s; the clip will be shorter than its place and its last frame is held`);
  if (doc.brief.formats.length > 1 && !aspect) warnings.push(`one clip is made, shaped for ${shape}; the other shapes crop it (give an aspect to choose)`);
  const prompt = motionPrompt({intent, description, subject: doc.assets.find((a) => a.id === layer?.assetId)?.name?.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[._-]+/g, ' ') ?? scene.title, fromStill: !!layer});
  const note = {intent, ...(clean(description) ? {description: clean(description).slice(0, 500)} : {})};
  const ops = layer ? [{op: 'updateLayer', sceneId, layerId, changes: {generatedMotion: note}}] : [];
  if (ops.length) applyOps(doc, ops);
  return {
    intent, provider, warnings, ops,
    request: {kind: 'video', prompt, seconds: Math.round(clamp(wanted, min, max) * 10) / 10, aspect: shape,
      ...(layer ? {assetId: layer.assetId} : {}), target: {sceneId, ...(layer ? {layerId} : {})}},
  };
};

/** Puts a finished clip where it was asked for: in place of the still, or behind the scene's other layers. */
export const placeMotion = (doc, {sceneId, layerId, assetId}) => {
  const clip = doc.assets.find((a) => a.id === assetId);
  if (clip?.kind !== 'video') bad('place an imported video');
  const {scene, layer, index} = find(doc, sceneId, layerId);
  const span = layer?.duration ?? scene.duration - (layer?.at ?? 0);
  const warnings = clip.duration && clip.duration < span - 0.1 ? [`the clip is ${clip.duration}s of ${span}s; its last frame is held`] : [];
  let ops;
  if (layer) {
    const {type, assetId: from, generatedMotion, zoom, ...kept} = layer;
    ops = [{op: 'removeLayer', sceneId, layerId}, {op: 'addLayer', sceneId, index,
      layer: {...kept, type: 'video', assetId, muted: true, generatedMotion: {...generatedMotion, intent: generatedMotion?.intent ?? 'custom', from}}}];
  } else {
    const taken = new Set(doc.timeline.scenes.flatMap((s) => (s.layers ?? []).map((l) => l.id)));
    let n = 1;
    while (taken.has(`motion${n}`)) n++;
    const under = (scene.layers ?? []).findIndex((l) => l.type !== 'color');
    ops = [{op: 'addLayer', sceneId, index: under < 0 ? (scene.layers ?? []).length : under, layer: {id: `motion${n}`, type: 'video', assetId, muted: true}}];
  }
  applyOps(doc, ops);
  return {ops, warnings};
};

/** Stills that still wait for their motion. */
export const pendingMotion = (doc) => doc.timeline.scenes.flatMap((s) => (s.layers ?? [])
  .filter((l) => l.type === 'image' && l.generatedMotion).map((l) => ({sceneId: s.id, layerId: l.id, intent: l.generatedMotion.intent})));

export const assertMotion = (doc) => {
  const waiting = pendingMotion(doc);
  if (waiting.length) {
    throw new EngineError('MOTION_NOT_GENERATED', `motion was asked for and not made for: ${waiting.map((w) => `${w.sceneId}/${w.layerId}`).join(', ')}. Generate it, or remove generatedMotion from those layers.`, waiting);
  }
};
