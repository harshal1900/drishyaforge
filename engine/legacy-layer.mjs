// The `legacy` layer: one scene of a legacy episode, drawn by the legacy React templates (src/templates, src/story)
// inside the timeline. This holds what both sides need to know about it: where its pictures are named, what a valid
// one looks like and how its stored line timing follows the narration. No files or React here.
import {isColor} from './style.mjs';

// Copies of the names in src/registry.ts and src/studio/dialogue.ts: Node cannot load TypeScript from an installed
// package, so the engine keeps its own. test/legacy.test.mjs fails when they drift apart.
export const LEGACY_TEMPLATES = ['story', 'hook', 'exchange', 'compare', 'code', 'architecture', 'appdemo', 'recording', 'finale', 'closing', 'dialogue'];
export const EXPRESSIONS = ['neutral', 'happy', 'sad', 'surprised', 'worried'];
export const POSES = ['rest', 'wave', 'point', 'think', 'cheer'];
/** The shapes a template fits: every one for dialogue, the wide ones for the rest. */
export const templateFormats = (template) => (template === 'dialogue' ? ['landscape', 'portrait', 'vertical', 'square'] : ['landscape', 'portrait']);
export const ASSET_REF = 'asset:';
export const STORY_VIEWS = ['app', 'media', 'code', 'map', 'compare', 'tree', 'headline', 'transform', 'video'];
const BACKGROUNDS = ['garden', 'night', 'room', 'plain'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);

/** The objects in a template's settings whose `file` is a picture or clip that gets drawn. Any other `file` is a label. */
export const pictureSlots = (template, props) => {
  if (!isObject(props)) return [];
  if (template === 'appdemo') return list(props.shots).filter(isObject);
  if (template === 'recording') return [props];
  if (template !== 'story') return [];
  return list(props.beats).filter(isObject).flatMap((b) => (b.view === 'app' ? list(b.shots) : b.view === 'media' ? list(b.layers) : b.view === 'video' ? [b] : []).filter(isObject));
};

const refOf = (slot) => (typeof slot.file === 'string' && slot.file.startsWith(ASSET_REF) ? slot.file.slice(ASSET_REF.length) : undefined);

/** Asset ids a legacy layer draws; empty for any other layer. */
export const legacyAssetIds = (layer) => (layer?.type === 'legacy' ? pictureSlots(layer.legacy?.template, layer.legacy?.props).map(refOf).filter(Boolean) : []);

/** The settings with every picture reference replaced by its staged file (or, for a player, its URL). */
export const withLegacyFiles = (template, props, files) => {
  const out = structuredClone(props);
  for (const slot of pictureSlots(template, out)) {
    const id = refOf(slot);
    if (!id || !files[id]) throw new Error(`No staged file for asset "${id ?? slot.file}"`);
    slot.file = files[id];
  }
  return out;
};

/** What is wrong with a legacy layer, as messages. `assets` maps id to asset. */
export const legacyProblems = (layer, formats, assets) => {
  const problems = [];
  const need = (ok, message) => { if (!ok) problems.push(message); return ok; };
  const spec = layer.legacy;
  if (!need(isObject(spec) && isObject(spec.props), 'needs {template, props, takes}')) return problems;
  need(!layer.at, 'starts with its scene');
  need(!layer.box && !layer.crop && !layer.formats, 'fills the frame, so it takes no box, crop or per-shape placement');
  if (!need(LEGACY_TEMPLATES.includes(spec.template), `template must be one of: ${LEGACY_TEMPLATES.join(', ')}`)) return problems;
  for (const f of list(formats)) need(templateFormats(spec.template).includes(f), `template "${spec.template}" does not support the ${f} shape`);
  need(JSON.stringify(spec).length <= 200000, 'is too large');
  for (const slot of pictureSlots(spec.template, spec.props)) {
    // Only an imported asset may be drawn: a path or address here would be fetched by the renderer.
    need(['image', 'video'].includes(assets.get(refOf(slot))?.kind), `every picture needs "${ASSET_REF}<id>" of an imported image or video`);
  }
  if (spec.template === 'story') need(list(spec.props.beats).length && spec.props.beats.every((b) => STORY_VIEWS.includes(b?.view)), `a story needs beats with a view from: ${STORY_VIEWS.join(', ')}`);
  need(Array.isArray(spec.takes ?? []) && list(spec.takes).length <= 200 && list(spec.takes).every((t) => isObject(t) && typeof t.say === 'string' && t.seconds > 0 && Array.isArray(t.cues)), 'takes need say, seconds and cues');
  // These reach CSS and SVG attributes, where a url() would be fetched.
  need(Object.values(spec.style?.colors ?? {}).every(isColor), 'colours must be hex, rgb() or hsl()');
  need(Object.values(spec.style?.typography ?? {}).every((v) => Number.isFinite(v) || (typeof v === 'string' && /^[\w\s,.'"-]{1,200}$/.test(v))), 'typography holds numbers and font names');
  if (spec.template === 'dialogue') {
    need(spec.props.background === undefined || BACKGROUNDS.includes(spec.props.background), `background must be one of: ${BACKGROUNDS.join(', ')}`);
    const cast = isObject(spec.cast) ? spec.cast : {};
    for (const c of Object.values(cast)) need(['kid', 'robot'].includes(c?.body) && ['main', 'accent', 'skin', 'hair'].every((k) => isColor(c.colors?.[k])), 'each figure needs a body (kid or robot) and colours');
    const order = list(spec.props.order ?? Object.keys(cast));
    need(order.length >= 1 && order.length <= 3 && order.every((id) => Object.hasOwn(cast, id)), 'order lists 1 to 3 figures of the cast');
    need(list(spec.dialogue).length && spec.dialogue.every((l) => order.includes(l?.who) && (!l.expression || EXPRESSIONS.includes(l.expression)) && (!l.pose || POSES.includes(l.pose))), 'dialogue lines need a figure on stage and known expressions and poses');
  }
  return problems;
};

// While a line has no recorded level, a figure's mouth moves in this plain pattern.
const FLAP = [0.15, 0.6, 0.35, 0.75, 0.1, 0.5, 0.8, 0.25];

/**
 * The scene as the legacy templates expect it: each narration line, in frames, with its caption pieces and mouth
 * levels. `spoken` is the narration as the engine places it, in seconds from the start of the scene, so an edited or
 * re-recorded line moves the pictures with it. Stored pieces and levels are used while the words are unchanged.
 */
export const legacyScene = (spec, spoken, fps, frames, id) => {
  const lines = spoken.map(({line, start, end}, i) => {
    // Stored pieces and levels time the whole take, so they do not fit part of a recording.
    const take = spec.takes?.[i]?.say === line.text && line.in === undefined && line.out === undefined ? spec.takes[i] : undefined;
    const seconds = Math.max(0.1, end - start);
    const scale = take ? seconds / take.seconds : 1;
    return {
      say: line.text, file: '', seconds, at: Math.round(start * fps), frames: Math.round(seconds * fps),
      cues: take ? take.cues.map((c) => ({text: c.text, start: c.start * scale, end: c.end * scale})) : [{text: line.text, start: 0, end: seconds}],
      ...(take?.mouth ? {mouth: take.mouth, mouthRate: take.mouthRate} : spec.voiced ? {mouth: Array.from({length: Math.ceil(seconds * 15)}, (_, k) => FLAP[k % FLAP.length]), mouthRate: 15} : {}),
    };
  });
  const order = spec.props.order ?? Object.keys(spec.cast ?? {});
  const dialogue = spec.template === 'dialogue' ? spoken.map(({line}, i) => {
    const stored = spec.dialogue[i] ?? {who: spec.dialogue.at(-1).who};
    return {...stored, say: line.text, who: order.includes(line.speakerId) ? line.speakerId : stored.who};
  }) : undefined;
  return {id, template: spec.template, badge: spec.badge, props: spec.props, from: 0, length: frames, lines, ...(dialogue ? {dialogue: dialogue.length ? dialogue : spec.dialogue} : {})};
};
