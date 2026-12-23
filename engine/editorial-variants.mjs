// Product and food advertisement variants led by music, voice or captions. Each is one proposal built from the
// person's own lines and pictures with a template; only the variant asked for is produced.
import {applyOps} from './ops.mjs';
import {EngineError} from './schema.mjs';
import {buildFromTemplate} from './templates/index.mjs';

export const VARIANTS = [
  {id: 'music-led', description: 'Cuts on the beat of your music; a few short words, no speech'},
  {id: 'voice-led', description: 'A generated or recorded voice carries it, with captions'},
  {id: 'caption-led', description: 'Silent-friendly: large captions carry it, music optional'},
];

const round = (t) => Math.round(t * 1000) / 1000;

/** Scene lengths snapped to whole beats. */
const toBeats = (ops, bpm) => {
  const beat = 60 / bpm;
  for (const op of ops) {
    if (op.op !== 'addScene') continue;
    const {scene} = op;
    const before = scene.duration;
    scene.duration = round(Math.max(2, Math.round(before / beat)) * beat);
    // A clip cannot be stretched past what it was planned to play.
    if (scene.duration > before && (scene.layers ?? []).some((l) => l.type === 'video')) scene.duration = before;
    for (const layer of scene.layers ?? []) {
      if ((layer.at ?? 0) >= scene.duration) layer.at = 0;
      if (layer.duration !== undefined) layer.duration = round(Math.min(layer.duration, scene.duration - (layer.at ?? 0)));
    }
  }
};

/**
 * {variant, ops, missing, warnings, ready}. `bpm` (from the person or from beat analysis) times a music-led cut.
 * Lines are the person's words: no claim, price or testimonial is added.
 */
export const planVariant = (doc, {variant, script, assetIds = [], template = 'vertical-product-ad', voice = 'tts', bpm, replace = false} = {}) => {
  if (!VARIANTS.some((v) => v.id === variant)) throw new EngineError('BAD_REQUEST', `variant must be one of: ${VARIANTS.map((v) => v.id).join(', ')}`);
  if (!['vertical-product-ad', 'cinematic-commercial', 'social-marketing'].includes(template)) throw new EngineError('BAD_REQUEST', 'use a product or marketing template');
  if (bpm !== undefined && !(bpm >= 40 && bpm <= 240)) throw new EngineError('BAD_REQUEST', 'bpm must be 40 to 240');
  const mode = variant === 'voice-led' ? (voice === 'recorded' ? 'recorded' : 'tts') : 'none';
  const captions = {...doc.brief.captions, enabled: variant !== 'music-led'};
  if (variant === 'caption-led') captions.size = Math.max(captions.size ?? 1, 1.3);
  const brief = {narration: {...doc.brief.narration, mode}, captions};
  const based = {...doc, brief: {...doc.brief, ...brief}};
  const built = buildFromTemplate(template, {doc: based, script, assetIds, replace});
  const ops = [{op: 'updateBrief', changes: brief}, ...built.ops];
  const missing = [...built.missing];
  const warnings = [...built.warnings];
  const hasMusic = doc.audio.music.length || ops.some((o) => o.op === 'addAudio' && o.track === 'music');
  if (variant === 'music-led') {
    if (!hasMusic) missing.push({role: 'music', required: true, message: 'add a music track you have the rights to'});
    if (bpm) toBeats(ops, bpm);
    else warnings.push({code: 'NO_TEMPO', message: 'give the tempo (bpm) to cut on the beat'});
  }
  applyOps(doc, ops);
  return {variant, ops, missing, warnings, ready: !missing.some((m) => m.required)};
};
