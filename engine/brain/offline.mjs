// Deterministic planner: no model, no network. It handles storyboards from a script and common edit requests,
// and asks a short question rather than guess. It only uses the person's own words for on-screen text.
import {applyOps} from '../ops.mjs';
import {sceneTimes, totalSeconds} from '../timing.mjs';

const round = (t) => Math.round(t * 100) / 100;
const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const SPOKEN_SECONDS = {...Object.fromEntries(NUMBER_WORDS.map((w, i) => [w, i + 1])), fifteen: 15, twenty: 20, thirty: 30, sixty: 60};
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const WORDS_PER_SECOND = 2.5;
const CALL_TO_ACTION = /\b(visit|order|book|buy|shop|sign up|subscribe|follow|call|try|get|join|download|reserve|learn more)\b/i;

const words = (text) => text.split(/\s+/).filter(Boolean);
const headline = (text, max = 70) => {
  if (text.length <= max) return text.replace(/[.\s]+$/, '');
  return `${text.slice(0, max).replace(/\s+\S*$/, '')}…`;
};

const freshIds = (doc) => {
  const used = new Set([...doc.timeline.scenes.flatMap((s) => [s.id, ...(s.layers ?? []).map((l) => l.id), ...(s.narration ?? []).map((n) => n.id)]), ...doc.audio.music.map((t) => t.id), ...doc.audio.sfx.map((t) => t.id)]);
  return (prefix) => {
    for (let n = 1; ; n++) if (!used.has(`${prefix}${n}`)) { used.add(`${prefix}${n}`); return `${prefix}${n}`; }
  };
};

// ---- storyboard ----

const splitScript = (script) => {
  const text = script.replace(/\r/g, '').trim();
  let parts = text.split(/\n\s*\n|^\s*(?:#+\s*)?scene\s+\d+\s*[:.-]?\s*/gim);
  if (parts.filter((p) => p?.trim()).length < 2) parts = text.split('\n');
  if (parts.filter((p) => p?.trim()).length < 2) parts = text.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [text];
  return parts.map((p) => p.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').replace(/\s+/g, ' ').trim()).filter(Boolean)
    .flatMap((p) => p.match(/.{1,480}(?:\s|$)|.{1,480}/g).map((x) => x.trim()));
};

const scriptIn = (doc, request) => {
  const marked = request.match(/\b(?:script|brief|points|storyboard|from|about)\b[^:\n]{0,40}:\s*([\s\S]+)$/i) ?? request.match(/^[^\n]{0,200}:\s*\n([\s\S]+)$/);
  if (marked) return marked[1].trim();
  const lines = request.trim().split('\n');
  if (lines.length > 2) return (/\b(story ?board|video|script)\b/i.test(lines[0]) ? lines.slice(1) : lines).join('\n').trim();
  return words(doc.brief.goal ?? '').length >= 8 ? doc.brief.goal : '';
};

// "make a video" asks for a new one; "make the video vertical" edits the one there is.
const NEW_VIDEO = /\b(create|make|generate|plan|draft)\b[^.\n]{0,40}?\b(a|an|new)\b[^.\n]{0,60}?\b(video|ad|advert|commercial|promo|presentation|explainer|tutorial|demo|reel)\b|\bturn (this|these|my)\b[^.\n]{0,40}\binto\b/i;
const wantsStoryboard = (doc, request) => /\bstory ?board\b|\bscript\s*:/i.test(request)
  || (!doc.timeline.scenes.length && (NEW_VIDEO.test(request) || request.trim().split('\n').length > 2));

const storyboard = (doc, request) => {
  const head = request.split(/[:\n]/)[0];
  const replace = /\b(replace|start over|from scratch)\b/i.test(head);
  if (doc.timeline.scenes.length && !replace && !/\b(add|append)\b/i.test(head)) return {ops: [], questions: ['The timeline already has scenes. Should the new storyboard replace them or be added after them?'], explanation: ''};
  const script = scriptIn(doc, request);
  if (words(script).length < 6) return {ops: [], questions: ['What should the video say? Paste a script or the key points, one per line, after "script:".'], explanation: ''};
  const parts = splitScript(script);
  if (parts.length > 60) return {ops: [], questions: ['That script makes more than 60 scenes. Which part should come first?'], explanation: ''};

  const ops = [];
  if (replace) for (const s of doc.timeline.scenes) ops.push({op: 'removeScene', sceneId: s.id});
  const changes = {};
  const genre = [[/\b(ad|advert|commercial|promo|marketing)\b/i, 'marketing'], [/\btutorial\b/i, 'tutorial'], [/\bpresentation\b/i, 'presentation'], [/\bexplainer\b/i, 'explainer'], [/\bproduct demo\b/i, 'product-demo']].find(([p]) => p.test(head))?.[1];
  if (genre) changes.genre = genre;
  if (/\bcinematic\b/i.test(head)) changes.style = 'cinematic';
  const target = Number(head.match(/(\d{1,4})\s*-?\s*(?:s\b|sec|second)/i)?.[1]) || undefined;
  if (target) changes.durationTargetSeconds = target;
  if (Object.keys(changes).length) ops.push({op: 'updateBrief', changes});

  const id = freshIds(doc);
  const natural = parts.map((p) => Math.max(2.5, words(p).length / WORDS_PER_SECOND + 0.6));
  const scale = target ? target / natural.reduce((a, b) => a + b, 0) : 1;
  const spoken = doc.brief.narration.mode !== 'original'; // the person's own recording carries the words
  for (const [i, text] of parts.entries()) {
    const last = i === parts.length - 1 && i > 0;
    const action = last && CALL_TO_ACTION.test(text);
    const role = i === 0 ? 'hook' : action ? 'cta' : last ? 'payoff' : 'explain';
    ops.push({op: 'addScene', scene: {
      id: id('s'), title: headline(text, 40), role, duration: round(Math.min(3600, Math.max(1, natural[i] * scale))),
      ...(i ? {transitionIn: {type: 'fade', seconds: 0.4}} : {}),
      layers: [{id: id('l'), type: i === 0 ? 'title' : action ? 'cta' : 'text', text: headline(text)}],
      narration: spoken ? [{id: id('n'), text}] : [],
    }});
  }
  const notes = [`Proposed ${parts.length} scene(s) from your own wording.`];
  if (scale < 0.75) notes.push('The requested length is tight for this script; the narration may not fit, so consider trimming the text.');
  return {ops, questions: [], explanation: notes.join(' ')};
};

// ---- edits ----

/** Scene positions a clause talks about; `missing` holds numbers that do not exist. */
const scenesIn = (doc, clause) => {
  const count = doc.timeline.scenes.length;
  const found = new Set();
  const text = clause.toLowerCase().replace(new RegExp(`\\b(${NUMBER_WORDS.join('|')})\\b`, 'g'), (w) => NUMBER_WORDS.indexOf(w) + 1);
  for (const m of text.matchAll(/\bscenes?\s+(\d+(?:\s*(?:&|and|,)\s*\d+)*)/g)) for (const n of m[1].match(/\d+/g)) found.add(Number(n) - 1);
  for (const [i, o] of ORDINALS.entries()) if (new RegExp(`\\b${o} scene\\b`).test(text)) found.add(i);
  if (/\blast scene\b|\bthe (ending|outro)\b/.test(text)) found.add(count - 1);
  if (/\bthe (intro|introduction|opening|hook)\b/.test(text)) found.add(0);
  for (const [i, s] of doc.timeline.scenes.entries()) if (new RegExp(`\\bscene\\s+${s.id.toLowerCase()}\\b`).test(text) && !/^\d+$/.test(s.id)) found.add(i);
  const all = [...found];
  return {indexes: all.filter((i) => i >= 0 && i < count), missing: all.filter((i) => i < 0 || i >= count)};
};

/** Longest a scene can be without running past the end of a source clip it plays. */
const sourceLimit = (doc, scene) => Math.min(3600, ...(scene.layers ?? []).flatMap((l) => {
  const asset = l.type === 'video' && l.freezeAt === undefined && doc.assets.find((a) => a.id === l.assetId);
  return asset?.duration ? [(l.at ?? 0) + (asset.duration - (l.in ?? 0)) / (l.speed ?? 1)] : [];
}));

const resize = (doc, scene, wanted, notes) => {
  const limit = sourceLimit(doc, scene);
  const duration = round(Math.max(0.5, Math.min(wanted, limit)));
  if (wanted > limit) notes.push(`Scene "${scene.id}" stops at ${duration}s, where its source clip ends.`);
  if (duration === scene.duration) return [];
  const ops = [{op: 'updateScene', sceneId: scene.id, changes: {duration}}];
  for (const l of scene.layers ?? []) {
    const changes = {};
    const at = Math.min(l.at ?? 0, round(Math.max(0, duration - 0.5)));
    if (at !== (l.at ?? 0)) changes.at = at;
    if (l.duration !== undefined) {
      const wasFull = (l.at ?? 0) + l.duration >= scene.duration - 0.01;
      const length = wasFull ? duration - at : Math.min(l.duration, duration - at);
      if (round(length) !== l.duration) changes.duration = round(Math.max(0.05, length));
    }
    if (Object.keys(changes).length) ops.push({op: 'updateLayer', sceneId: scene.id, layerId: l.id, changes});
  }
  const lines = scene.narration ?? [];
  if (lines.some((n) => n.at > duration)) ops.push({op: 'setNarration', sceneId: scene.id, lines: lines.map((n) => (n.at > duration ? {...n, at: round(Math.max(0, duration - 0.5))} : n))});
  const speech = lines.reduce((t, n) => t + (n.seconds ?? words(n.text).length / WORDS_PER_SECOND), 0);
  if (speech > duration + 0.3) notes.push(`Narration in scene "${scene.id}" is longer than ${duration}s; shorten its text too.`);
  return ops;
};

const durationRule = (doc, clause, targets, notes) => {
  const scenes = doc.timeline.scenes;
  if (!scenes.length) return {question: 'There are no scenes yet. Paste a script after "script:" to create them.'};
  const shorter = /\b(shorter|shorten|trim|tighten|faster)\b/i.test(clause);
  const exact = clause.match(/\b(to|be|it|at|exactly)?\s*(\d+(?:\.\d+)?)\s*-?\s*(?:seconds?|secs?|s)\b(?!\s*(?:shorter|longer))/i);
  const delta = clause.match(/\bby\s+(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\b/i) ?? clause.match(/(\d+(?:\.\d+)?)\s*(?:seconds?|secs?|s)\s+(?:shorter|longer)/i);
  const percent = clause.match(/(\d{1,3})\s*%/);
  const next = (current) => (delta ? current + (shorter ? -1 : 1) * Number(delta[1])
    : percent ? current * (1 + (shorter ? -1 : 1) * Number(percent[1]) / 100)
    : exact ? Number(exact[2])
    : current * (shorter ? 0.75 : 1.25));
  if (targets.length) return {ops: targets.flatMap((i) => resize(doc, scenes[i], next(scenes[i].duration), notes))};
  if (!/\b(video|it|ad|whole|everything|all|total|length|pace|pacing)\b/i.test(clause) && !/^\W*(shorter|longer)\W*$/i.test(clause)) return {question: `Which scene (1 to ${scenes.length}), or the whole video?`};
  const total = totalSeconds(doc);
  const goal = next(total);
  if (!(goal >= 1)) return {question: 'How long should the video be, in seconds?'};
  return {ops: [...scenes.flatMap((s) => resize(doc, s, s.duration * goal / total, notes)), {op: 'updateBrief', changes: {durationTargetSeconds: round(goal)}}]};
};

const captionsRule = (doc, clause, targets, notes) => {
  const off = /\b(remove|hide|turn off|disable|no|without|drop)\b|\boff\b/i.test(clause);
  if (!off && !/\b(add|show|turn on|enable|with|want|include|put|need|captions? on|subtitles? on)\b/i.test(clause)) return {question: 'Should captions be on or off?'};
  if (!off && !doc.timeline.scenes.some((s) => s.narration?.length) && !Object.keys(doc.transcripts).length) notes.push('There is no narration text or transcript yet, so captions stay empty until one is added.');
  if (!!doc.brief.captions?.enabled === !off) { notes.push(`Captions are already ${off ? 'off' : 'on'}.`); return {ops: []}; }
  return {ops: [{op: 'updateBrief', changes: {captions: {...doc.brief.captions, enabled: !off}}}]};
};

const keepVoiceRule = (doc, clause, targets, notes) => {
  const ops = [{op: 'updateBrief', changes: {narration: {...doc.brief.narration, mode: 'original'}}}];
  for (const s of doc.timeline.scenes) for (const l of s.layers ?? []) {
    if (l.type === 'video' && (l.muted || l.volume === 0)) ops.push({op: 'updateLayer', sceneId: s.id, layerId: l.id, changes: {muted: null, volume: null}});
  }
  notes.push('Your recorded sound is used and no generated voice is added. Scene text is left as it is.');
  return {ops};
};

const styleRule = (doc, clause, targets, notes) => {
  const less = /\b(less|not so|not too)\b/i.test(clause);
  const style = less ? 'restrained' : /cinematic|filmic|movie/i.test(clause) ? 'cinematic' : /warm/i.test(clause) ? 'warm-commercial' : /energetic|punchy|lively|creator/i.test(clause) ? 'creator' : 'restrained';
  const chosen = targets.length ? targets.map((i) => doc.timeline.scenes[i]) : doc.timeline.scenes;
  const ops = targets.length ? [] : [{op: 'updateBrief', changes: {style}}];
  if (style === 'cinematic') for (const s of chosen) {
    if ((targets.length || doc.timeline.scenes.indexOf(s) > 0) && (s.transitionIn?.type ?? 'cut') === 'cut') ops.push({op: 'updateScene', sceneId: s.id, changes: {transitionIn: {type: 'fade', seconds: 0.6}}});
    for (const l of s.layers ?? []) {
      if (l.type !== 'video' && l.type !== 'image') continue;
      const changes = {};
      if ((l.colorGrade ?? 'none') === 'none') changes.colorGrade = 'moody';
      if (l.type === 'image' && !l.zoom?.length) changes.zoom = [{t: 0, scale: 1, x: 0.5, y: 0.5}, {t: s.duration, scale: 1.08, x: 0.5, y: 0.5}];
      if (Object.keys(changes).length) ops.push({op: 'updateLayer', sceneId: s.id, layerId: l.id, changes});
    }
  }
  if (!ops.length && targets.length) return {question: 'That scene already has the grading and transition I can apply. What else should change?'};
  if (style === 'cinematic') notes.push('This changes grading, transitions and motion only; it does not generate new footage.');
  return {ops};
};

const formatRule = (doc, clause, targets, notes) => {
  const named = ['landscape', 'portrait', 'vertical', 'square'].filter((f) => new RegExp(`\\b${f}\\b`, 'i').test(clause));
  if (!named.length) named.push('vertical'); // a reel, a short or a TikTok
  const formats = /\b(add|also|as well|too)\b/i.test(clause) ? [...new Set([...doc.brief.formats, ...named])] : named;
  if (formats.includes('vertical') && /\b(reel|shorts|tiktok)\b/i.test(clause) && totalSeconds(doc) > 90) notes.push(`The video is ${Math.round(totalSeconds(doc))}s long; short-form apps favour much shorter ones.`);
  if (formats.join() === doc.brief.formats.join()) { notes.push(`The format is already ${formats.join(' and ')}.`); return {ops: []}; }
  return {ops: [{op: 'updateBrief', changes: {formats}}]};
};

const speedRule = (doc, clause) => {
  const slower = /\bslow/i.test(clause);
  const speed = round(Math.min(2, Math.max(0.5, (doc.brief.narration.speed ?? 1) + (slower ? -0.1 : 0.1))));
  return {ops: [{op: 'updateBrief', changes: {narration: {...doc.brief.narration, speed}}}]};
};

const removeRule = (doc, clause, targets) => (targets.length
  ? {ops: targets.map((i) => ({op: 'removeScene', sceneId: doc.timeline.scenes[i].id}))}
  : {question: `Which scene should be removed (1 to ${doc.timeline.scenes.length})?`});

const moveRule = (doc, clause, targets) => {
  const count = doc.timeline.scenes.length;
  const to = clause.match(/\b(?:to (?:position )?|before scene |after scene )(\d+)\b/i);
  const index = /\b(start|beginning|front|first)\b/i.test(clause) ? 0 : /\b(end|last)\b/i.test(clause) ? count - 1 : to ? Number(to[1]) - 1 : null;
  const moved = clause.match(/\bmove\s+(?:the\s+)?scene\s+(\d+)/i);
  const from = moved ? Number(moved[1]) - 1 : targets[0];
  if (index === null || !(from >= 0 && from < count)) return {question: 'Which scene should move, and to what position?'};
  // "before/after scene N" counts positions after the moved scene has been taken out.
  const after = /\bafter scene\b/i.test(clause), before = /\bbefore scene\b/i.test(clause);
  const position = after ? index + (from > index ? 1 : 0) : before ? index - (from < index ? 1 : 0) : index;
  return {ops: [{op: 'moveScene', sceneId: doc.timeline.scenes[from].id, index: Math.max(0, position)}]};
};

const splitRule = (doc, clause, targets, notes, quoted, context) => {
  const here = /\b(here|playhead)\b/i.test(clause) && context.playheadSeconds !== undefined ? sceneTimes(doc).find((t) => context.playheadSeconds > t.start && context.playheadSeconds < t.end) : undefined;
  const scene = here?.scene ?? doc.timeline.scenes[targets[0]];
  if (!scene) return {question: 'Which scene should be split?'};
  const at = here ? round(context.playheadSeconds - here.start) : Number(clause.match(/\bat\s+(\d+(?:\.\d+)?)/i)?.[1] ?? scene.duration / 2);
  return {ops: [{op: 'splitScene', sceneId: scene.id, at}]};
};

const textRule = (doc, clause, targets, notes, quoted, context) => {
  const chosen = selectedLayer(doc, context);
  const picked = chosen && typeof chosen.layer.text === 'string' && SELECTED.test(clause) ? chosen : undefined;
  const scene = picked?.scene ?? doc.timeline.scenes[targets[0]];
  if (!scene || !quoted) return {question: 'Which scene, and what exact text (in quotes)?'};
  const layer = picked?.layer ?? (scene.layers ?? []).find((l) => typeof l.text === 'string');
  const ops = [layer ? {op: 'updateLayer', sceneId: scene.id, layerId: layer.id, changes: {text: quoted}} : {op: 'addLayer', sceneId: scene.id, layer: {id: freshIds(doc)('l'), type: 'title', text: quoted}}];
  if (/\btitle\b/i.test(clause)) ops.push({op: 'updateScene', sceneId: scene.id, changes: {title: quoted}});
  return {ops};
};

const ctaRule = (doc, clause, targets, notes, quoted) => {
  const scene = doc.timeline.scenes[targets[0] ?? doc.timeline.scenes.length - 1];
  const text = quoted || doc.brief.brand?.cta;
  if (!scene) return {question: 'There are no scenes yet. Create a storyboard first.'};
  if (!text) return {question: 'What should the call to action say? Put it in quotes.'};
  return {ops: [{op: 'addLayer', sceneId: scene.id, layer: {id: freshIds(doc)('l'), type: 'cta', text}}]};
};

const transitionRule = (doc, clause, targets) => {
  const type = /\bremove|no\b|\bcuts?\b/i.test(clause) ? 'cut' : ['slide', 'zoom', 'wipe'].find((t) => clause.toLowerCase().includes(t)) ?? 'fade';
  const chosen = targets.length ? targets : doc.timeline.scenes.map((_, i) => i).slice(1);
  return {ops: chosen.map((i) => ({op: 'updateScene', sceneId: doc.timeline.scenes[i].id, changes: {transitionIn: {type, seconds: type === 'cut' ? 0 : 0.5}}}))};
};

/** Imported audio that is neither a voice take nor already on a sound track. */
const freeAudio = (doc) => {
  const taken = new Set([...doc.timeline.scenes.flatMap((s) => (s.narration ?? []).map((n) => n.assetId)), ...doc.audio.music.map((t) => t.assetId), ...doc.audio.sfx.map((t) => t.assetId)]);
  return doc.assets.filter((a) => a.kind === 'audio' && !taken.has(a.id));
};
const newMusic = (doc, assetId) => ({op: 'addAudio', track: 'music', item: {id: freshIds(doc)('m'), assetId, start: 0, gainDb: -18, fadeIn: 1, fadeOut: 2, loop: true}});

const musicRule = (doc, clause, targets, notes, quoted, context) => {
  const tracks = doc.audio.music;
  const replace = /\b(replace|swap|change|different|another|new)\b/i.test(clause);
  const unmute = /\bunmute\b/i.test(clause);
  const mute = !unmute && /\bmute\b/i.test(clause);
  const remove = /\b(remove|delete|no|without|drop)\b/i.test(clause);
  const quieter = /\b(quieter|lower|softer|reduce|down)\b/i.test(clause);
  const louder = /\b(louder|raise|increase|up)\b/i.test(clause);
  if (mute || unmute || remove || quieter || louder) {
    if (!tracks.length) { notes.push('There is no music track to change.'); return {ops: []}; }
    return {ops: tracks.map((t) => (remove ? {op: 'removeAudio', track: 'music', id: t.id}
      : {op: 'updateAudio', track: 'music', id: t.id, changes: mute || unmute ? {muted: mute} : {gainDb: Math.max(-60, Math.min(12, (t.gainDb ?? 0) + (quieter ? -6 : 3)))}}))};
  }
  if (!replace && !/\b(add|use|put|want|with)\b/i.test(clause)) return {question: 'Should the music be added, replaced, removed, quieter or louder?'};
  const free = freeAudio(doc);
  const picked = free.find((a) => a.id === context.selection?.assetId);
  if (!picked && free.length !== 1) return {question: free.length ? 'Which imported audio file is the music? Select it and ask again.' : 'Import a music file you have the rights to, select it, then ask again.'};
  const assetId = (picked ?? free[0]).id;
  // Replacing keeps the level, fades and timing of the track that is there.
  if (replace && tracks.length) return {ops: tracks.map((t) => ({op: 'updateAudio', track: 'music', id: t.id, changes: {assetId}}))};
  return {ops: [newMusic(doc, assetId)]};
};

// ---- edits that follow the editor's selection ----

const SELECTED = /\b(selected|selection|this|it|current)\b/i;

/** The selected layer with its scene, if the selection still exists. */
const selectedLayer = (doc, context) => {
  for (const scene of doc.timeline.scenes) {
    const layer = (scene.layers ?? []).find((l) => l.id === context.selection?.layerId);
    if (layer) return {scene, layer};
  }
  return undefined;
};

/** Scene position of the selection, else (for "this scene") of the playhead. */
const sceneInView = (doc, clause, context) => {
  const {sceneId, layerId, narrationId} = context.selection ?? {};
  const scenes = doc.timeline.scenes;
  const chosen = scenes.findIndex((s) => s.id === sceneId || (s.layers ?? []).some((l) => l.id === layerId) || (s.narration ?? []).some((n) => n.id === narrationId));
  if (chosen >= 0) return chosen;
  if (context.playheadSeconds === undefined || !/\b(here|playhead|this (scene|clip|shot|part))\b/i.test(clause)) return -1;
  return sceneTimes(doc).findIndex((t) => context.playheadSeconds >= t.start && context.playheadSeconds < t.end);
};

const NARRATION_TRIMMED = 'Narration in the removed time goes too. Check the words before applying.';

/** "remove the first five seconds", for the whole video or for a named or selected scene. */
const trimRule = (doc, clause, targets, notes) => {
  const match = clause.match(/\b(first|last|opening|final)\s+(\d+(?:\.\d+)?|[a-z]+)\s*-?\s*(?:seconds?|secs?|s)\b/i);
  const n = match && (Number(match[2]) || SPOKEN_SECONDS[match[2].toLowerCase()]);
  if (!n) return {question: 'How many seconds, and from the start or the end?'};
  const front = /first|opening/i.test(match[1]);
  const ofScene = /\b(of|from|in)\b[^.]*\b(scene|clip|shot)\b/i.test(clause);
  if (ofScene && targets.length !== 1) return {question: 'From which scene?'};
  if (ofScene) {
    const scene = doc.timeline.scenes[targets[0]];
    if (n > scene.duration - 0.1) return {question: `That scene is only ${scene.duration}s long. Should I remove the whole scene?`};
    if (scene.narration?.length) notes.push(NARRATION_TRIMMED);
    return {ops: [{op: 'trimScene', sceneId: scene.id, allowRemoval: true, ...(front ? {from: n} : {to: round(scene.duration - n)})}]};
  }
  const total = totalSeconds(doc);
  if (!(n < total - 0.1)) return {question: `The video is ${total}s long. How much should be removed?`};
  const [lo, hi] = front ? [0, n] : [round(total - n), total];
  const ops = sceneTimes(doc).flatMap(({scene, start, end}) => {
    if (end <= lo + 0.001 || start >= hi - 0.001) return [];
    const left = round(front ? end - hi : lo - start);
    if (scene.narration?.length && !notes.includes(NARRATION_TRIMMED)) notes.push(NARRATION_TRIMMED);
    if (left < 0.1) return [{op: 'removeScene', sceneId: scene.id}];
    return [{op: 'trimScene', sceneId: scene.id, allowRemoval: true, ...(front ? {from: round(hi - start)} : {to: left})}];
  });
  // Music and effects are placed on the edited timeline, so they move with the cut.
  if (front) for (const track of ['music', 'sfx']) for (const item of doc.audio[track]) {
    const at = item.start ?? 0;
    if (!at) continue;
    if (at >= n) ops.push({op: 'updateAudio', track, id: item.id, changes: {start: round(at - n)}});
    else if (track === 'sfx') ops.push({op: 'removeAudio', track, id: item.id});
    else ops.push({op: 'updateAudio', track, id: item.id, changes: {start: 0}});
  }
  notes.push('Picture, narration and captions in the removed part go with it. Check the new start and end.');
  return {ops};
};

const resizeRule = (doc, clause, targets, notes, quoted, context) => {
  const factor = /\b(smaller|decrease|shrink|reduce)\b/i.test(clause) ? 0.8 : 1.25;
  const chosen = selectedLayer(doc, context);
  const captions = /\b(captions?|subtitles?)\b/i.test(clause);
  const all = /\b(captions|subtitles|all)\b/i.test(clause) && !/\bselected\b/i.test(clause);
  const textual = chosen && typeof chosen.layer.text === 'string';
  if (chosen && !all && (!captions || textual)) {
    const scale = round(Math.min(4, Math.max(0.1, (chosen.layer.scale ?? 1) * factor)));
    return {ops: [{op: 'updateLayer', sceneId: chosen.scene.id, layerId: chosen.layer.id, changes: {scale}}]};
  }
  if (captions && (all || context.selection?.narrationId)) {
    const size = round(Math.min(2, Math.max(0.5, (doc.brief.captions?.size ?? 1) * factor)));
    notes.push('Caption size is one setting, so it applies to every caption.');
    if (size === (doc.brief.captions?.size ?? 1)) { notes.push('Captions are already at that limit.'); return {ops: []}; }
    return {ops: [{op: 'updateBrief', changes: {captions: {...doc.brief.captions, size}}}]};
  }
  return {question: captions ? 'Which caption? Select it, or say "make the captions bigger" to resize them all.' : 'What should change size? Select it first.'};
};

const logoRule = (doc, clause, targets, notes, quoted, context) => {
  const scenes = doc.timeline.scenes;
  if (/\b(remove|delete|drop|hide|no)\b/i.test(clause)) {
    const ops = scenes.flatMap((s) => (s.layers ?? []).filter((l) => l.type === 'logo').map((l) => ({op: 'removeLayer', sceneId: s.id, layerId: l.id})));
    if (!ops.length) notes.push('There is no logo layer to remove.');
    return {ops};
  }
  if (!scenes.length) return {question: 'There are no scenes yet. Create a storyboard first.'};
  const images = doc.assets.filter((a) => a.kind === 'image');
  const named = images.filter((a) => /logo/i.test(a.name ?? ''));
  const asset = images.find((a) => a.id === context.selection?.assetId) ?? images.find((a) => a.id === doc.brief.brand?.logoAssetId) ?? (named.length === 1 ? named[0] : undefined);
  if (!asset) return {question: images.length ? 'Which imported picture is the logo? Select it and ask again.' : 'Import your logo as a picture, then ask again.'};
  const id = freshIds(doc);
  const where = /\b(end|ending|outro)\b/i.test(clause) ? scenes.length : /\b(start|beginning|intro|introduction|opening)\b/i.test(clause) ? 0 : null;
  if (where !== null) {
    return {ops: [{op: 'addScene', index: where, scene: {
      id: id('s'), title: 'Logo', role: where ? 'cta' : 'hook', duration: 3, ...(where ? {transitionIn: {type: 'fade', seconds: 0.4}} : {}),
      layers: [{id: id('l'), type: 'logo', assetId: asset.id, box: {x: 0.3, y: 0.3, w: 0.4, h: 0.3}, enter: {type: 'fade'}}],
    }}]};
  }
  if (!targets.length) return {question: 'Where should the logo go: at the start, at the end, or on which scene?'};
  return {ops: targets.map((i) => ({op: 'addLayer', sceneId: scenes[i].id, layer: {id: id('l'), type: 'logo', assetId: asset.id}}))};
};

/** "replace the selected scene": needs something to put there, either quoted text or a selected picture or clip. */
const replaceRule = (doc, clause, targets, notes, quoted, context) => {
  const chosen = selectedLayer(doc, context);
  const line = doc.timeline.scenes.flatMap((s) => (s.narration ?? []).map((n) => ({scene: s, n}))).find((x) => x.n.id === context.selection?.narrationId);
  if (quoted && line && /\b(caption|line|narration|sentence)\b/i.test(clause)) {
    if (line.n.assetId) notes.push('This line has a recorded take, which still says the old words.');
    return {ops: [{op: 'updateNarration', sceneId: line.scene.id, lineId: line.n.id, changes: {text: quoted}}]};
  }
  if (quoted) return textRule(doc, clause, targets, notes, quoted, context);
  const scene = chosen?.scene ?? doc.timeline.scenes[targets[0]];
  if (!scene) return {question: 'Which scene? Select it, and select the picture or clip to put there.'};
  const asset = doc.assets.find((a) => a.id === context.selection?.assetId && (a.kind === 'video' || a.kind === 'image'));
  const isMedia = (l) => l.type === 'video' || l.type === 'image';
  const layer = chosen && isMedia(chosen.layer) ? chosen.layer : (scene.layers ?? []).find(isMedia);
  if (!asset || asset.id === layer?.assetId) return {question: 'Replace it with what? Select an imported picture or clip, or give the new text in quotes.'};
  if (!layer) return {ops: [{op: 'addLayer', sceneId: scene.id, index: 0, layer: {id: freshIds(doc)('l'), type: asset.kind, assetId: asset.id}}]};
  // Source positions belonged to the old file.
  const ops = [{op: 'updateLayer', sceneId: scene.id, layerId: layer.id, changes: {type: asset.kind, assetId: asset.id, in: null, speed: null, freezeAt: null, crop: null, focus: null}}];
  if (asset.kind === 'video' && asset.duration && asset.duration < scene.duration) {
    const next = applyOps(doc, ops);
    ops.push(...resize(next, next.timeline.scenes.find((s) => s.id === scene.id), scene.duration, notes));
  }
  notes.push('Narration and on-screen text are unchanged; check that they still fit the new footage.');
  return {ops};
};

const DELIVERY_WORDS = [[/excit|energetic|enthusias|lively|upbeat/i, 'excited'], [/calm|quiet|gentle/i, 'quiet'], [/whisper/i, 'whisper'], [/serious/i, 'serious'], [/\bsad/i, 'sad'], [/emphatic/i, 'emphatic'], [/conversational|natural|normal/i, 'conversational']];

const toneRule = (doc, clause, targets, notes, quoted, context) => {
  const delivery = DELIVERY_WORDS.find(([p]) => p.test(clause))?.[1];
  if (doc.brief.narration.mode === 'original') return {question: 'The narration is your own recording, which I cannot change. Would you like to record a new take?'};
  const lines = doc.timeline.scenes.flatMap((s, i) => (s.narration ?? []).map((n) => ({s, i, n})))
    .filter(({i, n}) => (context.selection?.narrationId ? n.id === context.selection.narrationId : !targets.length || targets.includes(i)));
  const whole = !context.selection?.narrationId && !targets.length;
  const ops = whole ? [{op: 'updateBrief', changes: {narration: {...doc.brief.narration, delivery}}}] : [];
  ops.push(...lines.filter(({n}) => whole ? n.delivery !== undefined : true).map(({s, n}) => ({op: 'updateNarration', sceneId: s.id, lineId: n.id, changes: {delivery}})));
  if (lines.some(({n}) => n.assetId)) notes.push('Recorded takes keep sounding as recorded; record them again to change the performance.');
  if (delivery !== 'conversational') notes.push(`"${delivery}" is saved as direction. The built-in local voice cannot perform it, so it needs your own recording or another voice.`);
  return {ops};
};

const duplicateRule = (doc, clause, targets, notes, quoted, context) => {
  const chosen = selectedLayer(doc, context);
  if (chosen && !/\bscene\b/i.test(clause)) return {ops: [{op: 'duplicateLayer', sceneId: chosen.scene.id, layerId: chosen.layer.id}]};
  return targets.length ? {ops: targets.map((i) => ({op: 'duplicateScene', sceneId: doc.timeline.scenes[i].id}))} : {question: 'What should be duplicated? Select a scene or layer.'};
};

const muteRule = (doc, clause, targets, notes, quoted, context) => {
  const muted = !/\bunmute\b/i.test(clause);
  const line = context.selection?.narrationId;
  const chosen = selectedLayer(doc, context);
  const scenes = chosen ? [chosen.scene] : targets.map((i) => doc.timeline.scenes[i]);
  if (line) {
    const scene = doc.timeline.scenes.find((s) => (s.narration ?? []).some((n) => n.id === line));
    if (scene) return {ops: [{op: 'updateNarration', sceneId: scene.id, lineId: line, changes: {muted}}]};
  }
  const ops = scenes.flatMap((s) => (s.layers ?? []).filter((l) => l.type === 'video' && (!chosen || l.id === chosen.layer.id)).map((l) => ({op: 'updateLayer', sceneId: s.id, layerId: l.id, changes: {muted}})));
  return ops.length ? {ops} : {question: 'Which clip? Select it first.'};
};

const removeSelectedRule = (doc, clause, targets, notes, quoted, context) => {
  const chosen = selectedLayer(doc, context);
  if (chosen) return {ops: [{op: 'removeLayer', sceneId: chosen.scene.id, layerId: chosen.layer.id}]};
  return {question: 'What should be removed? Select a layer, or say which scene.'};
};

// First match wins, so the more specific rules come first.
const RULES = [
  [/\b(remove|cut|trim|delete|drop)\b.*\b(first|last|opening|final)\s+[\w.]+\s*-?\s*(seconds?|secs?|s)\b/i, trimRule],
  [/^(?!.*\b(music|soundtrack|voice|narration|volume)\b)(?=.*\b(bigger|larger|enlarge|smaller|shrink|size)\b)/i, resizeRule],
  [/\b(duplicate|clone)\b/i, duplicateRule],
  [/\b(remove|delete)\s+(the\s+)?(selected|this)(\s+(layer|clip|text|title|caption|logo|image|picture|video|item|one))?\W*$/i, removeSelectedRule],
  [/\b(replace|swap)\b(?!.*\b(music|soundtrack)\b)/i, replaceRule],
  [/^(?!.*\b(music|soundtrack)\b)(?!(?!.*\bselected\b).*\b(voice ?over|narration)\b).*\b(un)?mute\b/i, muteRule],
  [/\blogo\b/i, logoRule],
  [/\b(captions?|subtitles?)\b/i, captionsRule],
  [/\b(my|my own|own|original)\s+(real\s+|recorded\s+)?(voice|audio|sound)\b/i, keepVoiceRule],
  [/\b(voice|narration|speech|speak|talk)\b.*\b(slower|faster)\b|\b(slower|faster)\b.*\b(voice|narration|speech)\b/i, speedRule],
  [/^(?=.*\b(voice ?over|voice|narration|narrator)\b)(?=.*(excit|energetic|enthusias|lively|upbeat|calm|quiet\b|gentle|whisper|serious|\bsad|emphatic|conversational|natural))/i, toneRule],
  [/\b(remove|no|without|mute|turn off)\b.*\b(voice ?over|narration|generated voice|ai voice)\b/i, (doc) => ({ops: [{op: 'updateBrief', changes: {narration: {...doc.brief.narration, mode: 'none'}}}]})],
  [/\b(music|soundtrack)\b/i, musicRule],
  [/\btransitions?\b/i, transitionRule],
  [/\b(call to action|cta)\b/i, ctaRule],
  [/\b(change|set|rename|update)\b.*\b(title|text|headline)\b|\b(title|text|headline)\b.*\bto\b/i, textRule],
  [/\b(remove|delete|drop|cut)\b.*\b(scenes?|intro|opening|outro|ending)\b/i, removeRule],
  [/\bmove\b/i, moveRule],
  [/\bsplit\b/i, splitRule],
  [/\b(landscape|portrait|vertical|square|reel|shorts|tiktok)\b/i, formatRule],
  [/\b(cinematic|filmic|movie|warm(er)?|restrained|subtle|calm(er)?|energetic|punchy|lively|creator style)\b/i, styleRule],
  [/\b(shorter|longer|shorten|lengthen|trim|tighten|extend|faster|slower)\b|\d\s*-?\s*(seconds?|secs?|s)\b/i, durationRule],
];

const AGAIN = /^\W*(?:(?:do|make) (?:that|it|the same) again|same again|again|once more)\W*$/i;
/** "make this vertical" asks for a shape, even before there is anything to shape. */
const SHAPE_ONLY = /^\W*(?:please\s+)?(?:make|turn|convert)\s+(?:this|it)\b[^:\n]{0,40}\b(?:landscape|portrait|vertical|square)\b[^:\n]{0,30}$/i;

/** `context`: a clean editor context (editor.mjs): selection, playheadSeconds, history. */
export const planOffline = (doc, request, context = {}) => {
  if (!request.trim()) return {ops: [], questions: ['What would you like to make or change?'], explanation: ''};
  if (AGAIN.test(request)) {
    const previous = context.history?.filter((h) => !AGAIN.test(h)).at(-1);
    if (!previous) return {ops: [], questions: ['What should I do again?'], explanation: ''};
    const plan = planOffline(doc, previous, {...context, history: undefined});
    return {...plan, explanation: [`Repeating: "${previous.slice(0, 120)}".`, plan.explanation].filter(Boolean).join(' ')};
  }
  if (!SHAPE_ONLY.test(request) && wantsStoryboard(doc, request)) return checked(doc, storyboard(doc, request));

  // Quoted text is kept whole so that words inside it are never read as commands.
  const quotes = [];
  const masked = request.replace(/"([^"]{1,500})"|“([^”]{1,500})”|(?<!\w)'([^']{1,500})'(?!\w)/g, (_, a, b, c) => `⟨${quotes.push(a ?? b ?? c) - 1}⟩`)
    .replace(/\bscenes?\s+\d+(?:\s*(?:,|and|&)\s*\d+)+/gi, (m) => m.replace(/\s*(?:,|and)\s*/gi, '&'));
  const clauses = masked.split(/\s*(?:[;\n]|\.\s|,(?!\d)|\bthen\b|\band\b(?!\s*\d))\s*/i).map((c) => c.trim()).filter((c) => c && !/^(please|also|thanks?)\W*$/i.test(c));

  let current = doc;
  let remembered = [];
  const ops = [], questions = [], notes = [], unknown = [];
  for (const clause of clauses) {
    const quoted = quotes[Number(clause.match(/⟨(\d+)⟩/)?.[1])];
    const {indexes, missing} = scenesIn(current, clause);
    if (missing.length) { questions.push(`There are ${current.timeline.scenes.length} scenes. Which one did you mean?`); continue; }
    if (indexes.length) remembered = indexes;
    const negated = /\b(don'?t|do not|never)\b/i.test(clause);
    const rule = negated && !/\b(my|original)\b.*\b(voice|audio)\b/i.test(clause) ? undefined : RULES.find(([pattern]) => pattern.test(clause))?.[1];
    if (!rule) { unknown.push(clause.replace(/⟨(\d+)⟩/g, (_, i) => `"${quotes[i]}"`)); continue; }
    // "this" or "the selected scene" means what the editor shows, unless the whole video is meant.
    const deictic = /\b(selected|current|here|playhead|this)\b/i.test(clause) && !/\b(video|ad|reel|everything|whole|all)\b/i.test(clause);
    const inView = !indexes.length && deictic ? sceneInView(current, clause, context) : -1;
    if (inView >= 0) remembered = [inView];
    else if (!indexes.length && /\b(selected scene|this scene)\b/i.test(clause)) { questions.push('No scene is selected. Which one do you mean?'); continue; }
    // A short follow-on such as "and shorter" refers to the scene named just before it.
    const targets = indexes.length ? indexes : inView >= 0 ? [inView] : words(clause).length <= 3 || /\b(it|that|them)\b/i.test(clause) ? remembered.filter((i) => i < current.timeline.scenes.length) : [];
    const result = rule(current, clause, targets, notes, quoted, context);
    if (result.question) { questions.push(result.question); continue; }
    if (!result.ops.length) continue;
    try { current = applyOps(current, result.ops); ops.push(...result.ops); } catch (error) { questions.push(`I could not do "${clause.slice(0, 80)}": ${error.message}`); }
  }
  if (unknown.length) questions.push(`I could not work out "${unknown.join('; ').slice(0, 120)}". Which scene should change, and how?`);
  const explanation = [ops.length ? `Proposed ${ops.length} change(s) for review; nothing is applied yet.` : '', ...new Set(notes)].filter(Boolean).join(' ');
  return {ops, questions: [...new Set(questions)].slice(0, 3), explanation};
};

/** A plan that would not apply is turned into a question instead. */
function checked(doc, plan) {
  if (!plan.ops.length) return plan;
  try { applyOps(doc, plan.ops); return plan; } catch (error) {
    return {ops: [], questions: [`I could not build that storyboard: ${error.message.slice(0, 200)}. Can you shorten or simplify the script?`], explanation: ''};
  }
}
