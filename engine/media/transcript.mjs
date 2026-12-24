// Imports subtitle and word-timing files as a setTranscript operation, in source time. The text is data: it is
// stripped of markup and control characters and never read as instructions.
import {EngineError} from '../schema.mjs';
import {joinText} from '../text-break.mjs';

const MAX_CHARS = 5_000_000, MAX_WORDS = 100_000;
const bad = (message) => new EngineError('BAD_TRANSCRIPT', message);
const round = (t) => Math.round(t * 1000) / 1000;
const clean = (text) => String(text ?? '').replace(/<[^<>]*>|\{\\[^{}]*\}/g, '').replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 2000);

const seconds = (stamp) => {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/.exec(stamp.trim());
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000 : NaN;
};

/** SRT and WebVTT blocks: an optional identifier, a timing line, then text. NOTE and STYLE blocks have no timing line. */
export const parseSubtitles = (text) =>
  text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/).flatMap((block) => {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) return [];
    const [from, to] = lines[at].split('-->');
    const start = seconds(from), end = seconds(to.trim().split(/\s+/)[0]);
    if (!(end >= start)) throw bad(`bad timing line "${lines[at].slice(0, 60)}"`);
    const words = joinText(lines.slice(at + 1).map(clean).filter(Boolean)).slice(0, 2000);
    return words ? [{start, end, text: words}] : [];
  });

// Words become sentences: a new segment after closing punctuation, a long gap or 16 words.
const group = (words) => {
  const segments = [];
  let current = [];
  const flush = () => {
    if (current.length) segments.push({start: current[0].start, end: current.at(-1).end, text: joinText(current.map((w) => w.text)), words: current});
    current = [];
  };
  for (const word of words) {
    if (current.length && word.start - current.at(-1).end > 0.8) flush();
    current.push(word);
    if (/[.!?।。？！]$/.test(word.text) || current.length >= 16) flush();
  }
  flush();
  return segments;
};

const toWord = (w) => {
  const text = clean(w?.text ?? w?.word), start = Number(w?.start), end = Number(w?.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) throw bad('every word needs text, start and end in seconds');
  const confidence = w?.confidence ?? w?.probability ?? w?.score;
  // A guessed time stays marked, so a recording is never cut on it.
  return {text, start, end, ...(Number.isFinite(confidence) && confidence >= 0 && confidence <= 1 ? {confidence} : {}), ...(w?.approximate === true ? {approximate: true} : {})};
};

/** Accepts [{word|text,start,end}], {words:[…]} or {segments:[{start,end,text,words?}]}. */
export const parseJsonWords = (text) => {
  let data;
  try { data = JSON.parse(text); } catch { throw bad('not valid JSON'); }
  const list = (words) => {
    if (!Array.isArray(words) || words.length > MAX_WORDS) throw bad('expected a list of at most 100000 entries');
    return words.map(toWord).filter((w) => w.text);
  };
  if (Array.isArray(data) || Array.isArray(data?.words)) return group(list(Array.isArray(data) ? data : data.words));
  if (!Array.isArray(data?.segments)) throw bad('expected words or segments');
  return data.segments.flatMap((s) => {
    if (Array.isArray(s?.words) && s.words.length) {
      const words = list(s.words);
      return words.length ? [{start: words[0].start, end: words.at(-1).end, text: joinText(words.map((w) => w.text)), words}] : [];
    }
    const segment = toWord(s);
    return segment.text ? [segment] : [];
  });
};

// The document requires ordered, non-overlapping segments; overlapping cues are trimmed to follow one another.
const order = (segments) => {
  let last = 0;
  return [...segments].sort((a, b) => a.start - b.start).map((s) => {
    const start = round(Math.max(s.start, last));
    last = round(Math.max(s.end, start));
    return {start, end: last, text: s.text, ...(s.words ? {words: s.words.map((w) => ({...w, start: round(w.start), end: round(w.end)}))} : {})};
  });
};

/** `format` is srt, vtt or json. */
export const parseTranscript = (text, format) => {
  if (typeof text !== 'string' || text.length > MAX_CHARS) throw bad('the transcript must be text of at most 5 MB');
  if (!['srt', 'vtt', 'json'].includes(format)) throw bad('format must be srt, vtt or json');
  const segments = order(format === 'json' ? parseJsonWords(text) : parseSubtitles(text));
  if (!segments.length) throw bad('no timed text found');
  return segments;
};

export const transcriptOps = (assetId, text, format) => [{op: 'setTranscript', assetId, segments: parseTranscript(text, format), source: `import:${format}`}];
