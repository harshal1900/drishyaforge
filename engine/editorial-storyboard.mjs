// Storyboards from the person's own script. A scene is a beat: it may hold several shots (camera keys and timed
// pictures) and several dialogue turns. Visual and sound direction are kept apart. Nothing is written for the
// person and nothing is invented: a picture that was not supplied is requested.
//
// Script form: one beat per line or blank-line block. "Name: words" is a dialogue turn. Direction in brackets,
// "[visual: ...]", "[shot: close]", "[sound: ...]", "[music: ...]", is never spoken.
import {applyOps, OPERATIONS} from './ops.mjs';
import {CAMERA_SHOTS} from './contracts.mjs';
import {FORMATS, GENRES, STYLES} from './schema.mjs';
import {sceneTimes} from './timing.mjs';

const round = (t) => Math.round(t * 100) / 100;
const WORDS_PER_SECOND = 2.5;
const SHOT_SECONDS = 4;
const MAX_SHOTS = 4;
const MAX_TURNS = 6;
const CALL_TO_ACTION = /\b(visit|order|book|buy|shop|sign up|subscribe|follow|call|try|get|join|download|reserve|learn more)\b/i;
const DIRECTION = /\[\s*(visual|shot|sound|sfx|music|ambience)\s*:\s*([^\]]{1,200})\]/gi;
const FRAMING = {wide: 1, overhead: 1, reaction: 1.2, mid: 1.15, close: 1.35, insert: 1.5};

export const wordCount = (text) => text.split(/\s+/).filter(Boolean).length;
export const headline = (text, max = 70) => (text.length <= max ? text.replace(/[.\s]+$/, '') : `${text.slice(0, max).replace(/\s+\S*$/, '')}…`);

const clean = (p) => p.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').replace(/\s+/g, ' ').trim();
const chunks = (p) => p.match(/.{1,480}(?:\s|$)|.{1,480}/g)?.map((x) => x.trim()) ?? [];

const TURN = /^([\p{Lu}][\p{L}\p{N}_-]{0,30})\s*:\s+(.+)$/u;
/** Dialogue when the names are cast members, or when every line is "Name: words" and at least two names speak. */
const speakers = (lines, cast) => {
  const spoken = lines.map((l) => l.replace(DIRECTION, '').trim()).filter(Boolean);
  const known = new Set(cast.flatMap((c) => [c.id.toLowerCase(), c.name.toLowerCase()]));
  const names = spoken.map((l) => l.match(TURN)?.[1].toLowerCase());
  if (names.some((n) => n && known.has(n))) return (name) => known.has(name.toLowerCase());
  return names.every(Boolean) && new Set(names).size > 1 && names.length > new Set(names).size ? () => true : () => false;
};

/** Beats as [{turns: [{speaker?, text}], visual: [], shots: [], sound: [{kind, direction}]}]. */
export const parseScript = (script, cast = []) => {
  const text = String(script ?? '').replace(/\r/g, '').trim();
  const isName = speakers(text.split('\n'), cast);
  const dialogue = text.split('\n').some((l) => { const m = clean(l.replace(DIRECTION, '')).match(TURN); return m && isName(m[1]); });
  let blocks = text.split(/\n\s*\n|^\s*(?:#+\s*)?scene\s+\d+\s*[:.-]?\s*/gim).filter((p) => p?.trim());
  if (!dialogue) {
    if (blocks.length < 2) blocks = text.split('\n').filter((p) => p.trim());
    if (blocks.length < 2) blocks = text.match(/[^.!?\[\]]*(?:\[[^\]]*\][^.!?\[\]]*)*(?:[.!?]+|$)/g)?.filter((p) => p.trim()) ?? [text];
  }
  const beats = [];
  for (const block of blocks) {
    let beat;
    const open = () => beats[beats.push(beat = {turns: [], visual: [], shots: [], sound: []}) - 1];
    open();
    for (const raw of dialogue ? block.split('\n') : [block.replace(/\n/g, ' ')]) {
      const directions = [...raw.matchAll(DIRECTION)];
      const said = clean(raw.replace(DIRECTION, ' '));
      const turn = dialogue ? said.match(TURN) : null;
      const named = turn && isName(turn[1]);
      if (said && beat.turns.length >= MAX_TURNS) open();
      for (const [, kind, value] of directions) {
        const k = kind.toLowerCase(), v = value.trim();
        if (k === 'visual') beat.visual.push(v);
        else if (k === 'shot') beat.shots.push(CAMERA_SHOTS.find((s) => v.toLowerCase().startsWith(s)) ?? 'mid');
        else beat.sound.push({kind: k === 'sound' ? 'sfx' : k, direction: v});
      }
      for (const part of chunks(named ? turn[2] : said)) beat.turns.push({...(named ? {speaker: turn[1]} : {}), text: part});
    }
  }
  return beats.filter((b) => b.turns.length || b.visual.length);
};

const GENRE_WORDS = [[/\b(ad|advert|commercial|promo|marketing)\b/i, 'marketing'], [/\btutorial\b/i, 'tutorial'], [/\bpresentation\b/i, 'presentation'], [/\bexplainer\b/i, 'explainer'], [/\bproduct demo\b/i, 'product-demo'], [/\b(story|cartoon)\b/i, 'character-story'], [/\bdocumentary\b/i, 'documentary']];

/** Choices stated in words, e.g. "a 30 second vertical cinematic ad". */
export const choicesIn = (head) => {
  const out = {};
  const genre = GENRE_WORDS.find(([p]) => p.test(head))?.[1];
  if (genre) out.genre = genre;
  if (/\bcinematic\b/i.test(head)) out.style = 'cinematic';
  const formats = FORMATS.filter((f) => new RegExp(`\\b${f}\\b`, 'i').test(head));
  if (formats.length) out.formats = formats;
  const seconds = Number(head.match(/(\d{1,4})\s*-?\s*(?:s\b|sec|second)/i)?.[1]) || undefined;
  if (seconds) out.targetSeconds = seconds;
  return out;
};

/** Only the choices that are both unstated and still at their defaults, with what was assumed. */
const openChoices = (doc, stated) => {
  const {brief} = doc;
  const ask = [];
  if (!stated.genre && brief.genre === 'explainer' && !brief.goal) ask.push({key: 'genre', question: 'What kind of video is this?', options: GENRES, assumed: brief.genre});
  if (!stated.formats && brief.formats.join() === 'landscape' && !doc.timeline.scenes.length) ask.push({key: 'formats', question: 'Which shapes should it be made in?', options: FORMATS, assumed: 'landscape'});
  if (!stated.style && brief.style === 'restrained' && !doc.timeline.scenes.length) ask.push({key: 'style', question: 'How should it feel?', options: STYLES, assumed: brief.style});
  if (brief.narration.mode === 'none' && !stated.narration) ask.push({key: 'narration', question: 'Who speaks: your recording, a generated voice, or captions only?', options: ['original', 'recorded', 'tts', 'none'], assumed: 'none'});
  return ask;
};

const usedIds = (doc) => {
  const used = new Set([...doc.timeline.scenes.flatMap((s) => [s.id, ...(s.layers ?? []).map((l) => l.id), ...(s.narration ?? []).map((n) => n.id)]), ...doc.audio.music.map((t) => t.id), ...doc.audio.sfx.map((t) => t.id)]);
  return (prefix) => {
    for (let n = 1; ; n++) if (!used.has(`${prefix}${n}`)) { used.add(`${prefix}${n}`); return `${prefix}${n}`; }
  };
};

/** One time-ordered list of what is seen, said and heard, in seconds from the start. */
export const cueList = (doc, storyboard) => {
  const starts = new Map(sceneTimes(doc).map((t) => [t.scene.id, t.start]));
  const order = {visual: 0, speech: 1, sound: 2};
  return storyboard.flatMap((entry) => {
    const start = starts.get(entry.sceneId) ?? 0;
    const cue = (at, kind, rest) => ({time: round(start + at), sceneId: entry.sceneId, kind, ...rest});
    return [
      ...(entry.shots ?? []).map((s) => cue(s.at, 'visual', {shotId: s.id, text: s.direction, seconds: s.seconds})),
      ...(entry.turns ?? []).map((t) => cue(t.at, 'speech', {text: t.text, ...(t.speaker ? {speaker: t.speaker} : {})})),
      ...(entry.sound ?? []).map((s) => cue(s.at, 'sound', {text: s.direction, track: s.kind})),
    ];
  }).sort((a, b) => a.time - b.time || order[a.kind] - order[b.kind]);
};

/**
 * Proposes {ops, storyboard, cues, choices, missing, questions, explanation}. Applies nothing.
 * Give `script` (the person's own words); a bare `topic` gets a request for the words instead of made-up ones.
 */
export const planStoryboard = (doc, {script, topic, assetIds, replace = false, ...stated} = {}) => {
  const ask = (question) => ({ops: [], storyboard: [], cues: [], choices: openChoices(doc, stated), missing: [], questions: [question], explanation: ''});
  if (wordCount(String(script ?? '')) < 6) return ask(topic ? `What should the video about "${String(topic).slice(0, 80)}" say? Paste a script, key points or your source text after "script:".` : 'What should the video say? Paste a script or the key points, one per line, after "script:".');
  const cast = doc.cast ?? [];
  const beats = parseScript(script, cast);
  if (beats.length > 60) return ask('That script makes more than 60 scenes. Which part should come first?');

  const {genre, style, formats, targetSeconds, narration} = stated;
  const changes = {
    ...(genre ? {genre} : {}), ...(style ? {style} : {}), ...(formats ? {formats} : {}), ...(targetSeconds ? {durationTargetSeconds: targetSeconds} : {}),
    ...(narration ? {narration: {...doc.brief.narration, mode: narration}} : {}),
  };
  const ops = [];
  if (replace) for (const s of doc.timeline.scenes) ops.push({op: 'removeScene', sceneId: s.id});
  if (Object.keys(changes).length) ops.push({op: 'updateBrief', changes});

  const id = usedIds(doc);
  const pool = doc.assets.filter((a) => (a.kind === 'video' || a.kind === 'image') && a.id !== doc.brief.brand?.logoAssetId && (!assetIds || assetIds.includes(a.id)));
  const spoken = (narration ?? doc.brief.narration.mode) !== 'original'; // the person's own recording carries the words
  const natural = beats.map((b) => Math.max(2.5, b.turns.reduce((t, turn) => t + wordCount(turn.text) / WORDS_PER_SECOND + 0.6, 0)));
  const scale = targetSeconds ? targetSeconds / natural.reduce((a, b) => a + b, 0) : 1;
  const storyboard = [], missing = [], scenes = [];
  let next = 0, reused = false;

  for (const [i, beat] of beats.entries()) {
    const text = beat.turns.map((t) => t.text).join(' ') || beat.visual[0];
    const last = i === beats.length - 1 && i > 0;
    const action = last && CALL_TO_ACTION.test(text);
    const role = i === 0 ? 'hook' : action ? 'cta' : last ? 'payoff' : 'explain';
    const duration = round(Math.min(3600, Math.max(1, natural[i] * scale)));
    const sceneId = id('s');

    const count = Math.min(MAX_SHOTS, Math.max(beat.shots.length, beat.visual.length, Math.ceil(duration / SHOT_SECONDS), 1));
    const each = duration / count;
    const layers = [], shots = [];
    for (let k = 0; k < count; k++) {
      const at = round(k * each), seconds = round((k === count - 1 ? duration : round((k + 1) * each)) - at);
      const camera = beat.shots[k] ?? ['wide', 'mid', 'close', 'mid'][(i + k) % 4];
      const direction = beat.visual[k] ?? beat.visual.at(-1) ?? `${camera} shot for: ${headline(text, 60)}`;
      const shotId = `${sceneId}-shot${k + 1}`;
      // Fresh material first; after that a supplied picture is reframed rather than replaced by something made up.
      let asset = pool[next];
      if (asset) next++; else if (pool.length) { asset = pool[k % pool.length]; reused = true; }
      if (asset) {
        const zoom = FRAMING[camera];
        layers.push({
          id: id('l'), type: asset.kind, assetId: asset.id, at, duration: seconds,
          ...(asset.kind === 'video' ? {...(doc.brief.narration.mode !== 'original' ? {muted: true} : {}), ...(asset.duration ? {in: round(at % Math.max(0.1, asset.duration - seconds))} : {})} : {}),
          ...(zoom > 1 ? {zoom: [{t: 0, scale: zoom, x: 0.5, y: 0.5}]} : {}),
        });
      } else missing.push({sceneId, shotId, description: direction, required: false});
      shots.push({id: shotId, at, seconds, camera, direction, ...(asset ? {assetId: asset.id} : {})});
    }
    layers.push({id: id('l'), type: i === 0 ? 'title' : action ? 'cta' : 'text', text: headline(text)});

    let at = 0;
    const total = beat.turns.reduce((t, turn) => t + wordCount(turn.text), 0) || 1;
    const turns = beat.turns.map((turn) => {
      const member = cast.find((c) => [c.id, c.name].some((n) => n.toLowerCase() === turn.speaker?.toLowerCase()));
      const entry = {...turn, at: round(at), ...(member ? {speakerId: member.id, voice: member.voiceId} : {})};
      at += duration * wordCount(turn.text) / total;
      return entry;
    });
    const sound = beat.sound.map((s, k) => ({...s, at: round((duration * k) / beat.sound.length)}));

    scenes.push({op: 'addScene', scene: {
      id: sceneId, title: headline(text, 40), role, duration,
      ...(i ? {transitionIn: {type: 'fade', seconds: 0.4}} : {}),
      camera: {shot: shots[0].camera, ...(shots.length > 1 ? {track: shots.map((s) => ({t: s.at, shot: s.camera}))} : {})},
      layers,
      narration: spoken ? turns.map((t) => ({id: id('n'), text: t.text, ...(t.at ? {at: t.at} : {}), ...(t.speakerId ? {speakerId: t.speakerId} : {}), ...(t.voice ? {voice: t.voice} : {})})) : [],
    }});
    storyboard.push({id: `board-${sceneId}`, sceneId, text: text.slice(0, 2000), seconds: duration, ...(genre ? {genre} : {}), role, turns: turns.map(({voice, ...t}) => t), shots, sound});
  }
  ops.push(...scenes);
  // Kept in the project once the engine has the operation; until then it travels with the proposal.
  if (OPERATIONS.setStoryboard) ops.push({op: 'setStoryboard', storyboard});

  const after = applyOps(doc, ops);
  const notes = [`Proposed ${scenes.length} scene(s) from your own wording.`];
  if (scale < 0.75) notes.push('The requested length is tight for this script; the narration may not fit, so consider trimming the text.');
  if (missing.length) notes.push(`${missing.length} shot(s) have no picture yet; supply them or they show text only.`);
  if (reused) notes.push('Some pictures are reused with a different framing.');
  if (storyboard.some((s) => s.sound.length)) notes.push('Sound direction is listed in the cue list; add the audio files to hear it.');
  return {ops, storyboard, cues: cueList(after, storyboard), choices: openChoices(doc, stated), missing, questions: [], explanation: notes.join(' ')};
};
