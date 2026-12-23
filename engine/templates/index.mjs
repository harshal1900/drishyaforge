// Starting timelines. Each template turns a script and imported assets into ordinary operations (engine/ops.mjs),
// so the result is proposed, reviewed and edited like any other change. A visual nobody supplied is reported,
// never invented.
import {readFileSync} from 'node:fs';
import {applyOps} from '../ops.mjs';
import {EngineError, SHOT_ROLES, STYLES} from '../schema.mjs';
import {STYLE_PRESETS} from './styles.mjs';
import {BUILDERS} from './builders.mjs';

const ALL = ['landscape', 'portrait', 'vertical', 'square'];
const visual = (role, required, description) => ({role, kinds: ['video', 'image'], required, description});

const TEMPLATES = [
  {id: 'educational-explainer', name: 'Educational explainer', genre: 'explainer', style: 'restrained', formats: ALL, needs: [visual('explain', false, 'pictures or clips that show the thing being explained; "a -> b" lines become diagrams')]},
  {id: 'technical-tutorial', name: 'Technical tutorial or demo', genre: 'tutorial', style: 'restrained', formats: ALL, needs: [visual('demo', true, 'a real screen recording or screenshots of the steps')]},
  {id: 'character-story', name: 'Character story', genre: 'character-story', style: 'restrained', formats: ALL, needs: []},
  {id: 'presentation-documentary', name: 'Presentation or documentary', genre: 'documentary', style: 'restrained', formats: ALL, needs: [visual('establishing', false, 'photographs, slides or footage to talk over')]},
  {id: 'social-marketing', name: 'Social marketing', genre: 'marketing', style: 'creator', formats: ALL, needs: [visual('hero', true, 'real pictures or clips of the product or service')]},
  {id: 'creator-talking-head', name: 'Creator or talking head edit', genre: 'creator', style: 'creator', formats: ALL, needs: [{role: 'presenter', kinds: ['video'], required: true, description: 'your own footage, speaking'}, visual('lifestyle', false, 'inserts shown picture-in-picture')]},
  {id: 'vertical-product-ad', name: 'Short vertical food or product ad', genre: 'marketing', style: 'warm-commercial', formats: ['vertical', 'portrait', 'square'], needs: [visual('detail', true, 'close shots of the real food or product; three to six work well')]},
  {id: 'cinematic-commercial', name: 'Cinematic commercial', genre: 'marketing', style: 'cinematic', formats: ['landscape'], needs: [
    visual('establishing', true, 'the real exterior or setting'), visual('action', false, 'preparation or making'), visual('hero', true, 'the product at its best'),
    visual('lifestyle', false, 'real customers who agreed to appear'), visual('reveal', false, 'the closing exterior or sign')]},
];

export const listTemplates = () => TEMPLATES.map((t) => ({...structuredClone(t), styles: [...STYLES]}));

const characters = () => Object.fromEntries(['pip', 'moss'].map((id) => [id, JSON.parse(readFileSync(new URL(`../../characters/${id}.json`, import.meta.url), 'utf8'))]));
const bad = (message) => { throw new EngineError('BAD_REQUEST', message); };

/** Script lines as strings or {text, title, highlight, role, assetId, who, expression, pose, focus, items}. */
export const scriptLines = (script) => {
  const list = typeof script === 'string' ? script.split('\n').filter((l) => l.trim()) : script ?? [];
  if (!Array.isArray(list) || list.length > 100) bad('the script must be at most 100 lines');
  return list.map((entry, i) => {
    const line = typeof entry === 'string' ? {text: entry} : entry;
    if (typeof line?.text !== 'string' || !line.text.trim() || line.text.length > 500) bad(`script line ${i + 1} needs 1 to 500 characters`);
    if (line.title !== undefined && (typeof line.title !== 'string' || line.title.length > 500)) bad(`script line ${i + 1} has a bad title`);
    if (line.role !== undefined && !SHOT_ROLES.includes(line.role)) bad(`script line ${i + 1} has an unknown role`);
    return {...line, text: line.text.trim()};
  });
};

/**
 * Returns `{ops, missing, warnings, ready}`. `ready` is false while a required visual is missing.
 * Existing scenes are kept unless `replace` is true.
 */
export const buildFromTemplate = (id, {doc, script, assetIds = [], style, replace = false} = {}) => {
  const template = TEMPLATES.find((t) => t.id === id);
  if (!template) bad(`unknown template "${id}"`);
  if (!doc?.timeline) bad('give the project document');
  const chosen = style ?? template.style;
  if (!STYLE_PRESETS[chosen]) bad(`style must be one of: ${STYLES.join(', ')}`);
  const assets = [...new Set(assetIds)].map((assetId) => doc.assets.find((a) => a.id === assetId) ?? bad(`no asset "${assetId}"`));
  const lines = scriptLines(script);
  for (const line of lines) if (line.assetId && !doc.assets.some((a) => a.id === line.assetId)) bad(`no asset "${line.assetId}"`);

  const used = new Set([
    ...doc.timeline.scenes.flatMap((s) => [s.id, ...(s.layers ?? []).map((l) => l.id), ...(s.narration ?? []).map((n) => n.id)]),
    ...doc.audio.music.map((m) => m.id), ...doc.audio.sfx.map((m) => m.id),
  ]);
  const newId = (base) => {
    for (let n = 1; ; n++) if (!used.has(`${base}-${n}`)) { used.add(`${base}-${n}`); return `${base}-${n}`; }
  };

  const narration = doc.brief.narration?.mode ?? 'none';
  const captions = doc.brief.captions?.enabled !== false;
  const missing = [], warnings = [], scenes = [];
  // Lines said aloud or read as captions; with neither, they are set as on-screen type.
  const asCaption = narration !== 'original' && (narration !== 'none' || captions);
  const context = {
    doc, lines, assets, brand: doc.brief.brand ?? {}, look: STYLE_PRESETS[chosen], style: chosen, asCaption, newId, characters: characters(),
    visuals: assets.filter((a) => a.kind === 'video' || a.kind === 'image'),
    need: (role, message, required = true) => missing.push({role, required, message}),
    warn: (code, message) => warnings.push({code, message}),
    scene: (value) => scenes.push({id: newId('scene'), transitionIn: scenes.length ? {...STYLE_PRESETS[chosen].transition} : undefined, ...value}),
  };
  BUILDERS[id](context);

  for (const format of doc.brief.formats) if (!template.formats.includes(format)) warnings.push({code: 'FORMAT_UNTESTED', message: `this template is composed for ${template.formats.join(', ')}; check ${format} carefully`});
  if (narration === 'recorded' && lines.some((l) => !l.assetId)) warnings.push({code: 'RECORDING_NEEDED', message: 'record each narration line and attach it; until then the lines are captions only'});

  const ops = [{op: 'updateBrief', changes: {genre: template.genre, style: chosen, ...(context.narrationMode ? {narration: {...doc.brief.narration, mode: context.narrationMode}} : {})}}];
  if (replace) ops.push(...doc.timeline.scenes.map((s) => ({op: 'removeScene', sceneId: s.id})));
  ops.push(...scenes.map((scene) => ({op: 'addScene', scene: JSON.parse(JSON.stringify(scene))})));

  const music = assets.filter((a) => a.kind === 'audio' && !lines.some((l) => l.assetId === a.id));
  if (music.length && !doc.audio.music.length) ops.push({op: 'addAudio', track: 'music', item: {id: newId('music'), assetId: music[0].id, start: 0, gainDb: -10, fadeIn: 0.5, fadeOut: 1.5, loop: true}});
  if (music.length > 1 || (music.length && doc.audio.music.length)) warnings.push({code: 'AUDIO_UNUSED', message: 'only one music track is placed; add other sounds as effects where they belong'});

  applyOps(doc, ops); // the proposal must be valid as a whole
  return {ops, missing, warnings, ready: !missing.some((m) => m.required)};
};
