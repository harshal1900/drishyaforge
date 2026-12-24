// Targeted revision: a follow-up names part of the video by scene, time or spoken words. It becomes validated
// operations with a readable account of what would change. Nothing is applied and nothing is approved here.
import {legacyAssetIds} from './legacy-layer.mjs';
import {planRequest} from './brain/index.mjs';
import {checkOps} from './brain/validate.mjs';
import {applyOps, diffDocuments} from './ops.mjs';
import {EngineError} from './schema.mjs';
import {sceneTimes, toEditedTimes, totalSeconds} from './timing.mjs';

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const bad = (message) => { throw new EngineError('BAD_REQUEST', message); };

/** Seconds from 12, "12s", "1:05" or "1:02:03.5". */
export const parseTime = (value) => {
  if (typeof value === 'number') return value;
  const m = String(value).trim().match(/^(?:(?:(\d+):)?(\d{1,2}):)?(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)?$/i);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3]) : NaN;
};

const sceneAtTime = (doc, t) => sceneTimes(doc).find((s) => t >= s.start && t < s.end);

/** Every place `text` is said or shown, as [{sceneId, time, where}] on the edited timeline. */
export const findSpoken = (doc, text) => {
  const wanted = ` ${norm(text)} `;
  if (wanted.length < 4) return [];
  const has = (s) => ` ${norm(s)} `.includes(wanted);
  const hits = [];
  for (const {scene, start} of sceneTimes(doc)) {
    for (const n of scene.narration ?? []) if (has(n.text)) hits.push({sceneId: scene.id, time: start + (n.at ?? 0), where: 'narration'});
    for (const l of scene.layers ?? []) if (has(l.text)) hits.push({sceneId: scene.id, time: start + (l.at ?? 0), where: 'on-screen text'});
  }
  for (const [assetId, transcript] of Object.entries(doc.transcripts ?? {})) {
    const words = transcript.segments.flatMap((s) => (s.words?.length ? s.words : norm(s.text).split(' ').map((w) => ({text: w, start: s.start}))));
    const flat = words.map((w) => norm(w.text));
    const needle = wanted.trim().split(' ');
    for (let i = 0; i + needle.length <= flat.length; i++) {
      if (!needle.every((w, k) => flat[i + k] === w)) continue;
      for (const time of toEditedTimes(doc, assetId, words[i].start)) {
        const scene = sceneAtTime(doc, time);
        if (scene) hits.push({sceneId: scene.scene.id, time, where: 'recording'});
      }
    }
  }
  return hits;
};

/** `target` is {sceneId} | {scene: 1-based} | {time} | {text}. Returns {sceneId, index, time?} or {question}. */
export const resolveTarget = (doc, target) => {
  const times = sceneTimes(doc);
  const found = (sceneId, time) => ({sceneId, index: times.findIndex((t) => t.scene.id === sceneId), ...(time === undefined ? {} : {time: Math.round(time * 1000) / 1000})});
  if (!times.length) return {question: 'There are no scenes yet, so there is nothing to revise.'};
  if (target?.sceneId !== undefined) return times.some((t) => t.scene.id === target.sceneId) ? found(target.sceneId) : {question: `There is no scene "${String(target.sceneId).slice(0, 64)}".`};
  if (target?.scene !== undefined) return times[target.scene - 1] ? found(times[target.scene - 1].scene.id) : {question: `There are ${times.length} scenes. Which one did you mean?`};
  if (target?.time !== undefined) {
    const t = parseTime(target.time);
    const hit = sceneAtTime(doc, t);
    return hit ? found(hit.scene.id, t) : {question: `The video is ${totalSeconds(doc)}s long. Which moment did you mean?`};
  }
  if (target?.text !== undefined) {
    const hits = findSpoken(doc, target.text);
    const scenes = [...new Set(hits.map((h) => h.sceneId))];
    if (scenes.length === 1) return found(scenes[0], hits[0].time);
    return {question: scenes.length ? `Those words appear in scenes ${scenes.map((id) => found(id).index + 1).join(', ')}. Which one?` : `I could not find "${String(target.text).slice(0, 80)}" in the narration, on-screen text or transcripts.`};
  }
  return bad('a target needs sceneId, scene, time or text');
};

const PART = '(?:\\b(?:the\\s+)?(?:part|bit|moment|scene|clip|shot)\\s+)?';
const SAID = new RegExp(`${PART}\\b(?:where|when)\\s+(?:i|it|we|they|the narrator|\\p{L}{1,30})\\s+(?:say|says|said|mention|mentions|mentioned)\\s+["“']([^"”']{2,200})["”']`, 'iu');
const AT = new RegExp(`${PART}\\b(?:at|around)\\s+(\\d{1,2}:\\d{2}(?:\\.\\d+)?|\\d+(?:\\.\\d+)?\\s*(?:s|secs?|seconds?)\\b)(?:\\s+mark\\b)?`, 'i');

/** The locator inside a follow-up such as "make the part where I say 'x' shorter": {target?, phrase?}. */
export const locatorIn = (request) => {
  const said = request.match(SAID);
  if (said) return {target: {text: said[1]}, phrase: said[0]};
  if (/\bscenes?\s+\d+/i.test(request)) return {};
  const at = request.match(AT);
  return at ? {target: {time: at[1]}, phrase: at[0]} : {};
};

const describe = (before, after) => {
  const number = (doc, id) => doc.timeline.scenes.findIndex((s) => s.id === id) + 1;
  return diffDocuments(before, after).map((c) => {
    if (c.section) return `${c.section} changes`;
    if (c.kind === 'added') return `adds scene "${c.sceneId}" as number ${number(after, c.sceneId)} (${c.after.duration}s)`;
    if (c.kind === 'removed') return `removes scene ${number(before, c.sceneId)} "${c.sceneId}" (${c.before.duration}s)`;
    if (c.kind === 'moved') return `scene "${c.sceneId}" moves from ${c.from + 1} to ${c.to + 1}`;
    const keys = [...new Set([...Object.keys(c.before), ...Object.keys(c.after)])].filter((k) => JSON.stringify(c.before[k]) !== JSON.stringify(c.after[k]));
    const length = c.before.duration !== c.after.duration ? ` (${c.before.duration}s to ${c.after.duration}s)` : '';
    return `scene ${number(before, c.sceneId)}: ${keys.join(', ')}${length}`;
  });
};

const assetIdsIn = (doc) => new Set([
  ...doc.timeline.scenes.flatMap((s) => [...(s.layers ?? []), ...(s.narration ?? [])].flatMap((x) => [x.assetId, ...legacyAssetIds(x)])),
  ...doc.audio.music.map((t) => t.assetId), ...doc.audio.sfx.map((t) => t.assetId),
].filter(Boolean));

/** The diff, cost, asset and limitation account of `ops`; throws if they are unsafe or do not apply. */
export const summarizeRevision = (doc, ops, {targetSceneId, usage, missing = []} = {}) => {
  checkOps(doc, ops, {transcripts: true});
  if (!ops.length) return {ops, diff: [], affects: {scenes: [], outsideTarget: [], unchanged: doc.timeline.scenes.map((s) => s.id)}, cost: {modelUsd: usage?.costUsd ?? 0, revoice: []}, assets: {added: [], dropped: [], missing}, limitations: []};
  const after = applyOps(doc, ops);
  const changes = diffDocuments(doc, after);
  const scenes = changes.filter((c) => c.sceneId && c.kind !== 'moved').map((c) => c.sceneId);
  const sections = changes.filter((c) => c.section).map((c) => c.section);
  const outsideTarget = targetSceneId ? [...scenes.filter((id) => id !== targetSceneId && !id.startsWith(`${targetSceneId}-`)), ...sections] : [];
  const lines = new Map(doc.timeline.scenes.flatMap((s) => s.narration ?? []).map((n) => [n.id, n]));
  const spoken = after.timeline.scenes.flatMap((s) => s.narration ?? []).filter((n) => {
    const old = lines.get(n.id);
    return !old || old.text !== n.text || old.delivery !== n.delivery || old.speed !== n.speed || old.voice !== n.voice;
  });
  const mode = after.brief.narration.mode;
  const revoice = mode === 'tts' ? spoken.map((n) => n.id) : [];
  const had = assetIdsIn(doc), has = assetIdsIn(after);
  const limitations = [];
  if (outsideTarget.length) limitations.push(`This also changes things outside the part you named: ${[...new Set(outsideTarget)].join(', ')}.`);
  if (mode === 'recorded' && spoken.length) limitations.push('Changed narration lines need a new recording.');
  if (mode === 'original' && spoken.length) limitations.push('Your original recording still says the old words.');
  if (Math.abs(totalSeconds(after) - totalSeconds(doc)) > 0.01) limitations.push(`Length goes from ${totalSeconds(doc)}s to ${totalSeconds(after)}s; check music and sound effect timing.`);
  limitations.push('The preview approval of the current revision will not carry over.');
  return {
    ops, diff: describe(doc, after),
    affects: {scenes, outsideTarget, unchanged: after.timeline.scenes.map((s) => s.id).filter((id) => !scenes.includes(id))},
    cost: {modelUsd: usage?.costUsd ?? 0, revoice},
    assets: {added: [...has].filter((id) => !had.has(id)), dropped: [...had].filter((id) => !has.has(id)), missing},
    limitations,
  };
};

/**
 * A follow-up as a proposal: {baseRevision, target?, ops, diff, affects, cost, assets, limitations, questions, explanation}.
 * `target` overrides a locator written in the request. Other options go to the planner (provider, router, env...).
 */
export const proposeRevision = async ({project, request, target, context, ...options}) => {
  const doc = project?.doc;
  if (!doc?.timeline || typeof request !== 'string' || !request.trim()) bad('give a project and a request in words');
  const found = target ? {target} : locatorIn(request);
  const empty = (question) => ({baseRevision: project.revision, ...summarizeRevision(doc, []), questions: [question], explanation: ''});
  let text = request, editor = context, at;
  if (found.target) {
    at = resolveTarget(doc, found.target);
    if (at.question) return empty(at.question);
    const name = `scene ${at.index + 1}`;
    const splitting = /\bsplit\b/i.test(request) && at.time !== undefined;
    if (found.phrase) text = request.replace(found.phrase, splitting ? 'here' : name);
    else if (!/\bscenes?\s+\d+/i.test(request)) text = `${request} (${name})`;
    editor = {...context, selection: {...context?.selection, sceneId: at.sceneId}, ...(at.time === undefined ? {} : {playheadSeconds: at.time})};
  }
  const plan = await planRequest({project, request: text, context: editor, ...options});
  const summary = summarizeRevision(doc, plan.ops, {targetSceneId: at?.sceneId, usage: plan.usage, missing: plan.missing ?? []});
  return {baseRevision: project.revision, ...(at ? {target: at} : {}), ...summary, questions: plan.questions ?? [], explanation: plan.explanation ?? '', provider: plan.provider};
};
