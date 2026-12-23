// Deterministic planner: no model, no network. It handles storyboards from a script and common edit requests,
// and asks a short question rather than guess. It only uses the person's own words for on-screen text.
import {applyOps} from '../ops.mjs';
import {sourceRange, totalSeconds} from '../timing.mjs';

const round = (t) => Math.round(t * 100) / 100;
const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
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
  if (/\bthe (intro|opening|hook)\b/.test(text)) found.add(0);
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
    if (doc.timeline.scenes.indexOf(s) > 0 && (s.transitionIn?.type ?? 'cut') === 'cut') ops.push({op: 'updateScene', sceneId: s.id, changes: {transitionIn: {type: 'fade', seconds: 0.6}}});
    for (const l of s.layers ?? []) {
      if (l.type !== 'video' && l.type !== 'image') continue;
      const changes = {};
      if ((l.colorGrade ?? 'none') === 'none') changes.colorGrade = 'moody';
      if (l.type === 'image' && !l.zoom?.length) changes.zoom = [{t: 0, scale: 1, x: 0.5, y: 0.5}, {t: s.duration, scale: 1.08, x: 0.5, y: 0.5}];
      if (Object.keys(changes).length) ops.push({op: 'updateLayer', sceneId: s.id, layerId: l.id, changes});
    }
  }
  if (style === 'cinematic') notes.push('This changes grading, transitions and motion only; it does not generate new footage.');
  return {ops};
};

const formatRule = (doc, clause) => {
  const named = ['landscape', 'portrait', 'vertical', 'square'].filter((f) => new RegExp(`\\b${f}\\b`, 'i').test(clause));
  const formats = /\b(add|also|as well|too)\b/i.test(clause) ? [...new Set([...doc.brief.formats, ...named])] : named;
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

const splitRule = (doc, clause, targets) => {
  const scene = doc.timeline.scenes[targets[0]];
  if (!scene) return {question: 'Which scene should be split?'};
  const at = Number(clause.match(/\bat\s+(\d+(?:\.\d+)?)/i)?.[1] ?? scene.duration / 2);
  return {ops: [{op: 'splitScene', sceneId: scene.id, at}]};
};

const textRule = (doc, clause, targets, notes, quoted) => {
  const scene = doc.timeline.scenes[targets[0]];
  if (!scene || !quoted) return {question: 'Which scene, and what exact text (in quotes)?'};
  const layer = (scene.layers ?? []).find((l) => typeof l.text === 'string');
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

const musicRule = (doc, clause, targets, notes) => {
  const tracks = doc.audio.music;
  const remove = /\b(remove|delete|no|without|drop|mute)\b/i.test(clause);
  const quieter = /\b(quieter|lower|softer|reduce|down)\b/i.test(clause);
  const louder = /\b(louder|raise|increase|up)\b/i.test(clause);
  if (remove || quieter || louder) {
    if (!tracks.length) { notes.push('There is no music track to change.'); return {ops: []}; }
    return {ops: tracks.map((t) => (remove ? {op: 'removeAudio', track: 'music', id: t.id}
      : {op: 'updateAudio', track: 'music', id: t.id, changes: {gainDb: Math.max(-60, Math.min(12, (t.gainDb ?? 0) + (quieter ? -6 : 3)))}}))};
  }
  if (!/\b(add|use|put|want|with)\b/i.test(clause)) return {question: 'Should the music be added, removed, quieter or louder?'};
  const spoken = new Set(doc.timeline.scenes.flatMap((s) => (s.narration ?? []).map((n) => n.assetId)));
  const free = doc.assets.filter((a) => a.kind === 'audio' && !spoken.has(a.id) && !tracks.some((t) => t.assetId === a.id));
  if (free.length !== 1) return {question: free.length ? 'Which imported audio file is the music?' : 'Import a music file you have the rights to, then ask again.'};
  return {ops: [{op: 'addAudio', track: 'music', item: {id: freshIds(doc)('m'), assetId: free[0].id, start: 0, gainDb: -18, fadeIn: 1, fadeOut: 2, loop: true}}]};
};

// First match wins, so the more specific rules come first.
const RULES = [
  [/\b(captions?|subtitles?)\b/i, captionsRule],
  [/\b(my|my own|own|original)\s+(real\s+|recorded\s+)?(voice|audio|sound)\b/i, keepVoiceRule],
  [/\b(voice|narration|speech|speak|talk)\b.*\b(slower|faster)\b|\b(slower|faster)\b.*\b(voice|narration|speech)\b/i, speedRule],
  [/\b(remove|no|without|mute|turn off)\b.*\b(voice ?over|narration|generated voice|ai voice)\b/i, (doc) => ({ops: [{op: 'updateBrief', changes: {narration: {...doc.brief.narration, mode: 'none'}}}]})],
  [/\b(music|soundtrack)\b/i, musicRule],
  [/\btransitions?\b/i, transitionRule],
  [/\b(call to action|cta)\b/i, ctaRule],
  [/\b(change|set|rename|update)\b.*\b(title|text|headline)\b|\b(title|text|headline)\b.*\bto\b/i, textRule],
  [/\b(remove|delete|drop|cut)\b.*\b(scenes?|intro|opening|outro|ending)\b/i, removeRule],
  [/\bmove\b/i, moveRule],
  [/\bsplit\b/i, splitRule],
  [/\b(landscape|portrait|vertical|square)\b/i, formatRule],
  [/\b(cinematic|filmic|movie|warm(er)?|restrained|subtle|calm(er)?|energetic|punchy|lively|creator style)\b/i, styleRule],
  [/\b(shorter|longer|shorten|lengthen|trim|tighten|extend|faster|slower)\b|\d\s*-?\s*(seconds?|secs?|s)\b/i, durationRule],
];

export const planOffline = (doc, request) => {
  if (!request.trim()) return {ops: [], questions: ['What would you like to make or change?'], explanation: ''};
  if (wantsStoryboard(doc, request)) return checked(doc, storyboard(doc, request));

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
    // A short follow-on such as "and shorter" refers to the scene named just before it.
    const targets = indexes.length ? indexes : words(clause).length <= 3 || /\b(it|that|them)\b/i.test(clause) ? remembered.filter((i) => i < current.timeline.scenes.length) : [];
    const result = rule(current, clause, targets, notes, quoted);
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
