// The versioned project document shared by the CLI, MCP server, REST API and AI planner.
// A document is plain JSON: brief, assets, a scene-based timeline, audio tracks and transcripts.
// Field reference: docs/ARCHITECTURE.md.

import {CAPTION_POSITIONS, EASINGS, FONT_IDS, FONT_WEIGHTS, FRAME_RATES, isColor, RESOLUTION_IDS, TEXT_ALIGNS, TEXT_SIZE} from './style.mjs';
import {processingChain} from './audio/filters.mjs';
import {castProblems} from './rig.mjs';
import {sceneryProblems} from './rig-stage.mjs';
import {legacyProblems} from './legacy-layer.mjs';
import {AUDIO_TRACK_KINDS, CAMERA_SHOTS, MOTION_CHANNELS, VISEME_SYLLABLES} from './contracts.mjs';

export const SCHEMA_VERSION = 1;

export const FORMATS = ['landscape', 'portrait', 'vertical', 'square'];
export const GENRES = ['explainer', 'tutorial', 'product-demo', 'character-story', 'presentation', 'documentary', 'marketing', 'creator'];
export const STYLES = ['creator', 'restrained', 'cinematic', 'warm-commercial'];
export const LAYER_TYPES = ['video', 'image', 'color', 'text', 'title', 'kinetic', 'callout', 'lowerThird', 'cta', 'endCard', 'diagram', 'particles', 'character', 'logo', 'legacy'];
export const SHOT_ROLES = ['hook', 'establishing', 'hero', 'detail', 'action', 'lifestyle', 'explain', 'demo', 'payoff', 'reveal', 'cta'];
export const TRANSITIONS = ['cut', 'fade', 'slide', 'zoom', 'wipe', 'crossfade'];
export {EASINGS};
export const ANIMATIONS = ['none', 'fade', 'rise', 'slideLeft', 'slideRight', 'pop', 'zoomIn', 'zoomOut', 'typewriter', 'wordByWord', 'mask'];
export const NARRATION_MODES = ['original', 'recorded', 'tts', 'none'];
export const DELIVERIES = ['conversational', 'quiet', 'whisper', 'excited', 'serious', 'sad', 'emphatic'];

export class EngineError extends Error {
  /** `code` is stable and safe to show a client; `details` is a list of {path, message}. */
  constructor(code, message, details) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
    if (details) this.details = details;
  }
}

export const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

export const emptyDocument = (brief = {}) => ({
  schemaVersion: SCHEMA_VERSION,
  brief: {
    genre: 'explainer', goal: '', audience: 'general', durationTargetSeconds: 60, formats: ['landscape'], language: 'en',
    style: 'restrained', captions: {enabled: true}, narration: {mode: 'none', voice: 'am_puck', speed: 1, delivery: 'conversational'}, brand: {},
    ...brief,
  },
  assets: [],
  timeline: {fps: 30, scenes: []},
  audio: {music: [], sfx: [], mix: {duckDb: -12, targetLufs: -16, truePeakDb: -1}},
  transcripts: {},
});

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const inUnit = (b) => isObject(b) && [b.x, b.y, b.w, b.h].every(Number.isFinite) && b.w > 0 && b.h > 0 && b.x >= 0 && b.y >= 0 && b.x + b.w <= 1.0001 && b.y + b.h <= 1.0001;

/** Every problem in a document as {path, message}; an empty list means it can be rendered. */
export const validateDocument = (doc) => {
  const problems = [];
  const need = (ok, path, message) => { if (!ok) problems.push({path, message}); return ok; };
  const oneOf = (v, list, path) => need(list.includes(v), path, `must be one of: ${list.join(', ')}`);
  const optional = (v, list, path) => v === undefined || oneOf(v, list, path);
  const num = (v, path, min, max) => need(Number.isFinite(v) && v >= min && v <= max, path, `must be a number from ${min} to ${max}`);
  const optionalNum = (v, path, min, max) => v === undefined || num(v, path, min, max);
  const list = (v, path) => (need(Array.isArray(v), path, 'must be a list') ? v : []);

  if (!need(isObject(doc), '', 'document must be an object')) return problems;
  need(doc.schemaVersion === SCHEMA_VERSION, 'schemaVersion', `this engine reads schema ${SCHEMA_VERSION}`);
  if (!need(isObject(doc.brief) && isObject(doc.timeline) && isObject(doc.audio), '', 'brief, timeline and audio are required')) return problems;

  const {brief} = doc;
  const flag = (v, path) => need(v === undefined || typeof v === 'boolean', path, 'must be true or false');
  const colour = (v, path) => need(v === undefined || isColor(v), path, 'must be a palette name, a hex colour or rgb()/hsl()');
  /** The type settings shared by text layers and captions. */
  const typeStyle = (v, path, extra = []) => {
    if (v === undefined || !need(isObject(v), path, 'must be an object')) return;
    const unknown = Object.keys(v).find((k) => !['family', 'weight', 'size', 'color', 'align', ...extra].includes(k));
    need(!unknown, `${path}.${unknown}`, 'is not a style setting');
    optional(v.family, FONT_IDS, `${path}.family`);
    optional(v.weight, FONT_WEIGHTS, `${path}.weight`);
    optional(v.align, TEXT_ALIGNS, `${path}.align`);
    colour(v.color, `${path}.color`);
  };
  const point = (v, path) => v === undefined || need(isObject(v) && [v.x, v.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1), path, 'x and y must be from 0 to 1');

  oneOf(brief.genre, GENRES, 'brief.genre');
  oneOf(brief.style, STYLES, 'brief.style');
  for (const [i, f] of list(brief.formats, 'brief.formats').entries()) oneOf(f, FORMATS, `brief.formats.${i}`);
  need(brief.formats?.length, 'brief.formats', 'choose at least one format');
  oneOf(brief.narration?.mode, NARRATION_MODES, 'brief.narration.mode');
  optional(brief.narration?.delivery, DELIVERIES, 'brief.narration.delivery');
  const voiceDirection = (v, path) => {
    // Pitch is in semitones from the voice's own; services that only describe pitch use its direction.
    optionalNum(v?.pitch, `${path}.pitch`, -12, 12);
    optional(v?.intensity, ['low', 'medium', 'high'], `${path}.intensity`);
    need(v?.emphasis === undefined || (Array.isArray(v.emphasis) && v.emphasis.length <= 20 && v.emphasis.every((w) => typeof w === 'string' && w.length <= 80)), `${path}.emphasis`, 'holds at most 20 words to stress');
  };
  voiceDirection(brief.narration, 'brief.narration');
  need(brief.narration?.strict === undefined || typeof brief.narration.strict === 'boolean', 'brief.narration.strict', 'must be true or false');
  need(brief.narration?.lipSync === undefined || typeof brief.narration.lipSync === 'boolean', 'brief.narration.lipSync', 'must be true or false');
  typeStyle(brief.captions, 'brief.captions', ['enabled', 'position', 'background', 'uppercase', 'speakerNames']);
  optionalNum(brief.captions?.size, 'brief.captions.size', 0.5, 2);
  optional(brief.captions?.position, CAPTION_POSITIONS, 'brief.captions.position');
  if (brief.captions?.background !== 'none') colour(brief.captions?.background, 'brief.captions.background');
  flag(brief.captions?.uppercase, 'brief.captions.uppercase');
  flag(brief.captions?.speakerNames, 'brief.captions.speakerNames');
  if (brief.progressBar !== undefined && need(isObject(brief.progressBar) && Object.keys(brief.progressBar).every((k) => ['from', 'to'].includes(k)), 'brief.progressBar', 'holds the colours from and to, both optional')) {
    colour(brief.progressBar.from, 'brief.progressBar.from');
    colour(brief.progressBar.to, 'brief.progressBar.to');
  }
  /** {written: spoken}; the brief may also group them under a language code. */
  const spellings = (v, path, grouped = false) => {
    if (v === undefined) return;
    const flat = (o) => isObject(o) && Object.keys(o).length <= 200 && Object.entries(o).every(([from, to]) => from.length <= 100 && typeof to === 'string' && to.length <= 200);
    need(isObject(v) && Object.entries(v).every(([from, to]) => (grouped && isObject(to) ? flat(to) : flat({[from]: to}))) && Object.keys(v).length <= 200, path, 'needs written words mapped to how to say them');
  };
  spellings(brief.narration?.pronunciations, 'brief.narration.pronunciations', true);
  if (brief.export !== undefined && need(isObject(brief.export), 'brief.export', 'must be an object')) {
    need(Object.keys(brief.export).every((k) => ['resolution', 'sizes', 'stems'].includes(k)), 'brief.export', 'holds resolution, sizes and stems; the frame rate is timeline.fps');
    need(brief.export.stems === undefined || typeof brief.export.stems === 'boolean', 'brief.export.stems', 'must be true or false');
    for (const [format, size] of Object.entries(brief.export.sizes ?? {})) {
      const {width: w, height: h} = size ?? {};
      // The short side stays at most 1080, so plan limits on resolution still hold, and at least 720 for the type.
      const fits = [w, h].every((v) => Number.isInteger(v) && v % 2 === 0 && v <= 2560) && Math.min(w, h) >= 720 && Math.min(w, h) <= 1080;
      const shaped = format === 'landscape' ? w > h : format === 'square' ? w / h >= 0.9 && w / h <= 1.1 : h > w;
      need(FORMATS.includes(format) && fits && shaped, `brief.export.sizes.${format}`, 'needs even sides, a short side of 720 to 1080, at most 2560, shaped like the format');
    }
    optional(brief.export.resolution, RESOLUTION_IDS, 'brief.export.resolution');
  }

  const assets = new Map();
  for (const [i, a] of list(doc.assets, 'assets').entries()) {
    const at = `assets.${i}`;
    need(ID.test(a?.id ?? '') && !assets.has(a.id), at, 'needs a unique id');
    need(['video', 'image', 'audio', 'font', 'document'].includes(a?.kind), `${at}.kind`, 'unknown asset kind');
    need(typeof a?.file === 'string' && !a.file.startsWith('/') && !a.file.split(/[\\/]/).includes('..') && !/^[a-z]+:/i.test(a.file), `${at}.file`, 'must be a relative path inside the project');
    assets.set(a?.id, a);
  }
  const assetOf = (id, kinds, path) => need(assets.has(id) && kinds.includes(assets.get(id).kind), path, `needs an imported ${kinds.join(' or ')} asset`);

  const castIds = new Set();
  for (const [i, c] of list(doc.cast ?? [], 'cast').entries()) {
    const at = `cast.${i}`;
    if (!need(isObject(c), at, 'must be an object')) continue;
    need(ID.test(c?.id ?? '') && !castIds.has(c.id), `${at}.id`, 'needs a unique cast id');
    castIds.add(c.id);
    need(typeof c?.name === 'string' && c.name.trim().length > 0, `${at}.name`, 'needs a name');
    flag(c?.adult);
    colour(c?.captionColor, `${at}.captionColor`);
    if (c?.voiceId !== undefined) need(typeof c.voiceId === 'string' && c.voiceId.length <= 120, `${at}.voiceId`, 'needs a stable voice identifier');
    if (c?.rig !== undefined) need(typeof c.rig === 'string' && c.rig.length <= 200, `${at}.rig`, 'needs a rig identifier');
    if (c?.palette !== undefined) need(isObject(c.palette) || typeof c.palette === 'string', `${at}.palette`, 'needs a palette name or colour map');
    for (const key of ['wardrobe', 'expressions', 'poses']) if (c?.[key] !== undefined) need(Array.isArray(c[key]), `${at}.${key}`, 'must be a list');
  }
  const actor = (id, path) => need(!id || !castIds.size || castIds.has(id), path, 'unknown cast id; add the character to cast first');
  const setIds = new Set();
  for (const [i, s] of list(doc.sets ?? [], 'sets').entries()) {
    const at = `sets.${i}`;
    if (!need(isObject(s), at, 'must be an object')) continue;
    need(ID.test(s?.id ?? '') && !setIds.has(s.id), `${at}.id`, 'needs a unique set id');
    setIds.add(s.id);
    need(typeof s?.name === 'string' && s.name.trim().length > 0, `${at}.name`, 'needs a name');
    for (const key of ['background', 'foreground', 'props', 'lighting', 'layers']) if (s?.[key] !== undefined) need(Array.isArray(s[key]) || isObject(s[key]), `${at}.${key}`, 'must be an object or list');
  }
  for (const [i, shot] of list(doc.storyboard ?? [], 'storyboard').entries()) {
    const at = `storyboard.${i}`;
    if (!need(isObject(shot), at, 'must be an object')) continue;
    need(typeof shot?.text === 'string' || Array.isArray(shot?.shots), at, 'needs text or shot entries');
    optionalNum(shot?.seconds, `${at}.seconds`, 0, 86400);
    optional(shot?.genre, GENRES, `${at}.genre`);
  }

  if (doc.research !== undefined && need(isObject(doc.research), 'research', 'must be an object')) {
    for (const key of ['sources', 'claims']) for (const [i, item] of list(doc.research[key] ?? [], `research.${key}`).entries()) need(isObject(item), `research.${key}.${i}`, 'must be an object');
  }

  // The authored continuity bible: what must stay the same, by name. Cross-references are checked by engine/continuity.mjs.
  if (doc.continuity !== undefined && need(isObject(doc.continuity), 'continuity', 'must be an object')) {
    for (const key of ['cast', 'wardrobe', 'sets', 'terms', 'chapters']) {
      for (const [i, item] of list(doc.continuity[key] ?? [], `continuity.${key}`).entries()) need(isObject(item), `continuity.${key}.${i}`, 'must be an object');
    }
  }
  optional(doc.brief.intendedUse, ['noncommercial', 'commercial'], 'brief.intendedUse');
  oneOf(doc.timeline.fps, FRAME_RATES, 'timeline.fps');
  const ids = new Set();
  const unique = (id, path) => { need(ID.test(id ?? '') && !ids.has(id), path, 'needs a unique id'); ids.add(id); };
  for (const [i, s] of list(doc.timeline.scenes, 'timeline.scenes').entries()) {
    const at = `timeline.scenes.${i}`;
    if (!need(isObject(s), at, 'must be an object')) continue;
    unique(s.id, `${at}.id`);
    num(s.duration, `${at}.duration`, 0.1, 3600);
    optional(s.role, SHOT_ROLES, `${at}.role`);
    actor(s.speakerId, `${at}.speakerId`);
    if (s.camera !== undefined && need(isObject(s.camera), `${at}.camera`, 'must be an object')) {
      optional(s.camera.shot, CAMERA_SHOTS, `${at}.camera.shot`);
      for (const [k, key] of list(s.camera.track ?? [], `${at}.camera.track`).entries()) {
        const cp = `${at}.camera.track.${k}`;
        if (!need(isObject(key), cp, 'must be an object')) continue;
        num(key.t, `${cp}.t`, 0, 3600);
        optional(key.shot, CAMERA_SHOTS, `${cp}.shot`);
        optional(key.easing, EASINGS, `${cp}.easing`);
        optionalNum(key.scale, `${cp}.scale`, 0.1, 8);
        point(key.focus, `${cp}.focus`);
      }
    }
    for (const [k, action] of list(s.actions ?? [], `${at}.actions`).entries()) {
      const ap = `${at}.actions.${k}`;
      if (!need(isObject(action), ap, 'must be an object')) continue;
      need(typeof action.type === 'string' && action.type.length > 0, `${ap}.type`, 'needs an action type');
      optionalNum(action.at, `${ap}.at`, 0, s.duration);
      optionalNum(action.duration, `${ap}.duration`, 0, 3600);
      optional(action.easing, EASINGS, `${ap}.easing`);
      actor(action.actorId, `${ap}.actorId`);
      actor(action.targetId, `${ap}.targetId`);
    }
    const lastCue = new Map(); // each speaker's cues are ordered; two mouths may move at once
    for (const [k, cue] of list(s.mouthCues ?? [], `${at}.mouthCues`).entries()) {
      const mp = `${at}.mouthCues.${k}`;
      if (!need(isObject(cue), mp, 'must be an object')) continue;
      num(cue.start, `${mp}.start`, 0, 3600);
      num(cue.end, `${mp}.end`, 0, 3600);
      need(cue.end >= cue.start && cue.start >= (lastCue.get(cue.actorId) ?? 0) - 0.001, mp, 'mouth cues need ordered start and end times');
      oneOf(cue.viseme, VISEME_SYLLABLES, `${mp}.viseme`);
      optionalNum(cue.confidence, `${mp}.confidence`, 0, 1);
      flag(cue.approximate);
      lastCue.set(cue.actorId, cue.end);
    }
    if (s.transitionIn) { oneOf(s.transitionIn.type, TRANSITIONS, `${at}.transitionIn.type`); optionalNum(s.transitionIn.seconds, `${at}.transitionIn.seconds`, 0, 3); flag(s.transitionIn.audio, `${at}.transitionIn.audio`); }
    for (const [j, l] of list(s.layers ?? [], `${at}.layers`).entries()) {
      const p = `${at}.layers.${j}`;
      if (!need(isObject(l), p, 'must be an object')) continue;
      unique(l.id, `${p}.id`);
      oneOf(l.type, LAYER_TYPES, `${p}.type`);
      actor(l.actorId, `${p}.actorId`);
      if (l.type === 'legacy') for (const message of legacyProblems(l, brief.formats, assets)) need(false, `${p}.legacy`, message);
      if (l.generatedMotion !== undefined) {
        need((l.type === 'image' || l.type === 'video') && isObject(l.generatedMotion) && ID.test(l.generatedMotion.intent ?? '')
          && (l.generatedMotion.description === undefined || (typeof l.generatedMotion.description === 'string' && l.generatedMotion.description.length <= 500))
          && Object.keys(l.generatedMotion).every((k) => ['intent', 'description', 'from'].includes(k)), `${p}.generatedMotion`, 'a picture or clip takes {intent, description?}');
      }
      if (l.motion !== undefined && need(isObject(l.motion), `${p}.motion`, 'must be an object')) {
        optional(l.motion.channel, MOTION_CHANNELS, `${p}.motion.channel`);
        optionalNum(l.motion.amount, `${p}.motion.amount`, 0, 4);
        optionalNum(l.motion.at, `${p}.motion.at`, 0, 3600);
        optionalNum(l.motion.duration, `${p}.motion.duration`, 0, 3600);
        optional(l.motion.easing, EASINGS, `${p}.motion.easing`);
      }
      if (l.grading !== undefined && need(isObject(l.grading), `${p}.grading`, 'must be an object')) {
        const known = ['contrast', 'brightness', 'saturation', 'temperature'];
        for (const key of known) optionalNum(l.grading[key], `${p}.grading.${key}`, -2, 2);
        need(Object.keys(l.grading).every((key) => known.includes(key)), `${p}.grading`, `holds ${known.join(', ')}; a LUT is applied to the media (asset derive, type lut)`);
      }
      need(l.lut === undefined, `${p}.lut`, 'a LUT is applied to the media: derive the asset with type lut');
      if (l.blend !== undefined && need(isObject(l.blend), `${p}.blend`, 'must be {mode}')) optional(l.blend.mode, ['normal', 'screen', 'multiply', 'overlay', 'lighten', 'darken'], `${p}.blend.mode`);
      if (l.mask !== undefined) {
        if (typeof l.mask === 'string') optional(l.mask, ['none', 'circle', 'rounded', 'rect', 'ellipse'], `${p}.mask`);
        else if (need(isObject(l.mask), `${p}.mask`, 'must be a shape name or object')) {
          oneOf(l.mask.type, ['rect', 'ellipse', 'polygon', 'feather'], `${p}.mask.type`);
          optionalNum(l.mask.feather, `${p}.mask.feather`, 0, 1);
          need(Object.keys(l.mask).every((key) => ['type', 'box', 'crop', 'feather', 'points'].includes(key)), `${p}.mask`, 'holds type, box, feather and points');
          const corners = l.mask.points;
          if (l.mask.type === 'polygon') need(Array.isArray(corners) && corners.length >= 3 && corners.length <= 64 && corners.every((c) => [c?.x, c?.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)), `${p}.mask.points`, 'a polygon needs 3 to 64 points {x, y} from 0 to 1');
          else need(corners === undefined, `${p}.mask.points`, 'only a polygon takes points');
          for (const key of ['box', 'crop']) if (l.mask[key] !== undefined) need(inUnit(l.mask[key]), `${p}.mask.${key}`, 'x, y, w, h must lie within 0 to 1');
        }
      }
      if (l.type === 'video' || l.type === 'image' || l.type === 'logo') assetOf(l.assetId, l.type === 'video' ? ['video'] : ['image'], `${p}.assetId`);
      if (['text', 'title', 'kinetic', 'callout', 'lowerThird', 'cta'].includes(l.type)) need(typeof l.text === 'string' && l.text.length > 0 && l.text.length <= 500, `${p}.text`, 'needs 1 to 500 characters');
      optionalNum(l.at, `${p}.at`, 0, s.duration);
      optionalNum(l.duration, `${p}.duration`, 0.05, 3600);
      optionalNum(l.in, `${p}.in`, 0, 86400);
      optionalNum(l.speed, `${p}.speed`, 0.25, 4);
      // Analysis tracks, keyed by source seconds. A track the renderer would not show is refused.
      const track = (keys, path, lo, hi) => need(Array.isArray(keys) && keys.length >= 1 && keys.length <= 2000
        && keys.every((k, i) => Number.isFinite(k?.t) && (!i || k.t > keys[i - 1].t) && [k.x, k.y].every((v) => Number.isFinite(v) && v >= lo && v <= hi) && Object.keys(k).every((n) => ['t', 'x', 'y'].includes(n))),
        path, `needs 1 to 2000 keys {t, x, y} with increasing t and x, y from ${lo} to ${hi}`);
      if (l.focusTrack !== undefined) {
        need((l.type === 'video') && l.fit !== 'contain', `${p}.focusTrack`, 'a focus track frames a video layer that covers its box');
        track(l.focusTrack, `${p}.focusTrack`, 0, 1);
      }
      if (l.subjects !== undefined) {
        need((l.type === 'video' || l.type === 'image') && Array.isArray(l.subjects) && l.subjects.length >= 1 && l.subjects.length <= 200
          && l.subjects.every((k) => Number.isFinite(k?.t) && inUnit(k) && Object.keys(k).every((n) => ['t', 'x', 'y', 'w', 'h'].includes(n))),
          `${p}.subjects`, 'a video or image layer takes 1 to 200 boxes {t, x, y, w, h} within 0 to 1');
      }
      if (l.stabilize !== undefined) {
        need(l.type === 'video' && isObject(l.stabilize) && Object.keys(l.stabilize).join() === 'keys', `${p}.stabilize`, 'a video layer takes {keys}');
        track(l.stabilize?.keys, `${p}.stabilize.keys`, -0.1, 0.1);
      }
      if (l.ramp !== undefined) {
        const keys = Array.isArray(l.ramp) ? l.ramp : [];
        need(l.type === 'video' && keys.length >= 1 && keys.length <= 32, `${p}.ramp`, 'a video layer takes 1 to 32 speed keys');
        need(l.speed === undefined, `${p}.ramp`, 'give either speed or ramp, not both');
        for (const [k, key] of keys.entries()) {
          num(key?.t, `${p}.ramp.${k}.t`, -86400, 86400);
          num(key?.speed, `${p}.ramp.${k}.speed`, 0.25, 4);
          need(!k || key?.t > keys[k - 1]?.t, `${p}.ramp.${k}.t`, 'keys need increasing times');
        }
      }
      optionalNum(l.volume, `${p}.volume`, 0, 2);
      optionalNum(l.opacity, `${p}.opacity`, 0, 1);
      optionalNum(l.scale, `${p}.scale`, 0.1, 4);
      optionalNum(l.rotation, `${p}.rotation`, -360, 360);
      optionalNum(l.fadeIn, `${p}.fadeIn`, 0, 30);
      optionalNum(l.fadeOut, `${p}.fadeOut`, 0, 30);
      typeStyle(l.style, `${p}.style`);
      optionalNum(l.style?.size, `${p}.style.size`, TEXT_SIZE.min, TEXT_SIZE.max);
      if (l.freezeAt !== undefined) num(l.freezeAt, `${p}.freezeAt`, 0, 86400);
      point(l.focus, `${p}.focus`);
      optional(l.fit, ['cover', 'contain'], `${p}.fit`);
      // Key times may be negative after a split: the move began before this piece.
      if (l.zoom !== undefined) for (const [k, key] of list(l.zoom, `${p}.zoom`).entries()) {
        const z = `${p}.zoom.${k}`;
        if (!need(isObject(key) && k < 100, z, 'at most 100 key objects')) continue;
        num(key.t, `${z}.t`, -86400, 86400);
        for (const n of ['scale', 'x', 'y']) optionalNum(key[n], `${z}.${n}`, ...(n === 'scale' ? [0.1, 8] : [0, 1]));
      }
      for (const key of ['box', 'crop']) if (l[key] !== undefined) need(inUnit(l[key]), `${p}.${key}`, 'x, y, w, h must lie within 0 to 1');
      for (const [f, o] of Object.entries(l.formats ?? {})) {
        oneOf(f, FORMATS, `${p}.formats`);
        for (const key of ['box', 'crop']) if (o?.[key] !== undefined) need(inUnit(o[key]), `${p}.formats.${f}.${key}`, 'x, y, w, h must lie within 0 to 1');
        point(o?.focus, `${p}.formats.${f}.focus`);
        optionalNum(o?.scale, `${p}.formats.${f}.scale`, 0.1, 4);
        optionalNum(o?.rotation, `${p}.formats.${f}.rotation`, -360, 360);
      }
      for (const key of ['enter', 'exit']) if (l[key]) { oneOf(l[key].type, ANIMATIONS, `${p}.${key}.type`); optional(l[key].easing, EASINGS, `${p}.${key}.easing`); optionalNum(l[key].seconds, `${p}.${key}.seconds`, 0.05, 30); }
    }
    for (const [j, n] of list(s.narration ?? [], `${at}.narration`).entries()) {
      const p = `${at}.narration.${j}`;
      unique(n?.id, `${p}.id`);
      need(typeof n?.text === 'string' && n.text.length <= 2000, `${p}.text`, 'needs text of at most 2000 characters');
      actor(n?.speakerId, `${p}.speakerId`);
      spellings(n?.pronunciations, `${p}.pronunciations`);
      optional(n?.delivery, DELIVERIES, `${p}.delivery`);
      voiceDirection(n, p);
      optionalNum(n?.at, `${p}.at`, 0, s.duration);
      optionalNum(n?.volume, `${p}.volume`, 0, 2);
      need(n?.muted === undefined || typeof n.muted === 'boolean', `${p}.muted`, 'must be true or false');
      if (n?.assetId) assetOf(n.assetId, ['audio'], `${p}.assetId`);
      // Caption phrases, timed in seconds of the recording.
      if (n?.phrases !== undefined) need(Array.isArray(n.phrases) && n.phrases.length <= 200 && n.phrases.every((x, i, all) => typeof x?.text === 'string' && x.text.length <= 2000 && Number.isFinite(x.start) && Number.isFinite(x.end) && x.start >= 0 && x.end >= x.start && x.start >= (all[i - 1]?.start ?? 0)), `${p}.phrases`, 'holds at most 200 ordered {text, start, end}');
      // `in` and `out` are seconds of the recording, for a line that plays part of it.
      if (n?.in !== undefined || n?.out !== undefined) {
        optionalNum(n.in, `${p}.in`, 0, 86400);
        optionalNum(n.out, `${p}.out`, 0, 86400);
        need(n.out === undefined || n.out > (n.in ?? 0), `${p}.out`, 'must be after in');
        need(!((n.in ?? 0) >= assets.get(n.assetId)?.duration), `${p}.in`, 'is past the end of the recording');
        // A longer length would play past the cut, into the words of the next part.
        need(n.out === undefined || !(n.seconds > n.out - (n.in ?? 0) + 0.002), `${p}.seconds`, 'must not be longer than the part from in to out');
        need(!!n.assetId && Number.isFinite(n.seconds) && n.seconds > 0, `${p}.seconds`, 'a line that plays part of a recording needs its assetId and seconds');
      }
    }
  }
  // Speeds and times reach the mixer as numbers; a speed of 0 would never finish being split into tempo steps.
  const soundNumbers = (t, p, maxFade) => {
    optionalNum(t?.in, `${p}.in`, 0, 86400);
    optionalNum(t?.speed, `${p}.speed`, 0.25, 4);
    optionalNum(t?.duration, `${p}.duration`, 0, 86400);
    for (const key of ['fadeIn', 'fadeOut']) optionalNum(t?.[key], `${p}.${key}`, 0, maxFade);
  };
  const processing = doc.audio.mix?.processing;
  if (processing !== undefined && need(isObject(processing), 'audio.mix.processing', 'maps a sound kind or track id to its clean-up steps')) {
    for (const [target, steps] of Object.entries(processing)) {
      // The same checks as the mixer's, so a setting is refused when it is made rather than at render.
      try { need(isObject(steps), `audio.mix.processing.${target}`, 'lists clean-up steps') && processingChain(steps, {filters: []}); } catch (error) {
        need(false, `audio.mix.processing.${target}`, error.code ? error.message : 'is not a valid clean-up setting');
      }
    }
  }
  for (const kind of ['music', 'sfx']) for (const [i, t] of list(doc.audio[kind], `audio.${kind}`).entries()) {
    const p = `audio.${kind}.${i}`;
    unique(t?.id, `${p}.id`);
    assetOf(t?.assetId, ['audio'], `${p}.assetId`);
    optionalNum(t?.start, `${p}.start`, 0, 86400);
    optionalNum(t?.gainDb, `${p}.gainDb`, -60, 12);
    soundNumbers(t, p, 3600);
    need(t?.muted === undefined || typeof t.muted === 'boolean', `${p}.muted`, 'must be true or false');
  }
  for (const [i, marks] of list(doc.audio.beats ?? [], 'audio.beats').entries()) {
    const p = `audio.beats.${i}`;
    if (!need(isObject(marks), p, 'must be an object')) continue;
    assetOf(marks.assetId, ['audio', 'video'], `${p}.assetId`);
    optionalNum(marks.confidence, `${p}.confidence`, 0, 1);
    need(Array.isArray(marks.beats) && marks.beats.length <= 20000 && marks.beats.every((t, j, all) => Number.isFinite(t) && t >= (j ? all[j - 1] : 0)), `${p}.beats`, 'needs rising times in seconds');
  }
  const trackIds = new Set();
  for (const [i, track] of list(doc.audio.tracks ?? [], 'audio.tracks').entries()) {
    const p = `audio.tracks.${i}`;
    if (!need(isObject(track), p, 'must be an object')) continue;
    need(ID.test(track?.id ?? '') && !trackIds.has(track.id), `${p}.id`, 'needs a unique track id');
    // Stems are chosen by kind or by one track's id, so an id must not also name a kind or another sound.
    need(![...AUDIO_TRACK_KINDS.filter((k) => k !== track.kind), 'narration', 'source', ...[...(doc.audio.music ?? []), ...(doc.audio.sfx ?? [])].map((t) => t?.id)].includes(track?.id), `${p}.id`, 'is already the name of a sound kind or another sound');
    trackIds.add(track.id);
    oneOf(track.kind, AUDIO_TRACK_KINDS, `${p}.kind`);
    if (track.assetId) assetOf(track.assetId, ['audio'], `${p}.assetId`);
    optionalNum(track.start, `${p}.start`, 0, 86400);
    optionalNum(track.gainDb, `${p}.gainDb`, -60, 12);
    optionalNum(track.duckDb, `${p}.duckDb`, -60, 0);
    soundNumbers(track, p, 30);
    flag(track.loop);
    flag(track.muted);
    flag(track.stem);
    actor(track.speakerId, `${p}.speakerId`);
  }
  for (const [assetId, t] of Object.entries(doc.transcripts ?? {})) {
    let last = 0;
    for (const [i, w] of list(t?.segments, `transcripts.${assetId}.segments`).entries()) {
      need(Number.isFinite(w?.start) && Number.isFinite(w?.end) && w.end >= w.start && w.start >= last - 0.001 && typeof w.text === 'string', `transcripts.${assetId}.segments.${i}`, 'segments need ordered start, end and text');
      last = w?.end ?? last;
    }
  }
  // Rigs, cast references and sets, once the basic shape above holds.
  if (!problems.length) problems.push(...castProblems(doc), ...sceneryProblems(doc));
  return problems;
};

export const assertValid = (doc) => {
  const problems = validateDocument(doc);
  if (problems.length) throw new EngineError('VALIDATION_FAILED', `${problems.length} problem(s): ${problems.slice(0, 3).map((p) => `${p.path} ${p.message}`).join('; ')}`, problems);
  return doc;
};
