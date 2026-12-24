// Word timings from a file the person supplies (JSON, SRT or VTT) lined up with a line's own words, and mouth
// cues worked out from them. Nothing here listens to audio: every guessed time is marked approximate.
import {EngineError} from '../schema.mjs';
import {joinText, textUnits} from '../text-break.mjs';
import {indicVisemes} from './visemes.mjs';

const round = (t) => Math.round(t * 1000) / 1000;
const bare = (text) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}']/gu, '');
const wordsIn = (text) => textUnits(text, {words: true}).map((u) => u.text);
const fail = (message) => { throw new EngineError('BAD_REQUEST', message); };

const clock = (stamp) => stamp.replace(',', '.').split(':').reduce((t, part) => t * 60 + Number(part), 0);

/** Each word of a cue gets its share of the time by length, which is a guess. */
const spread = (words, start, end, extra) => {
  const total = words.reduce((n, w) => n + w.length + 1, 0);
  let at = start;
  return words.map((word) => {
    const from = at;
    at += ((end - start) * (word.length + 1)) / total;
    return {text: word, start: round(from), end: round(at), ...extra};
  });
};

const cueWords = (content) => content.replace(/\r/g, '').split(/\n\n+/).flatMap((block) => {
  const lines = block.split('\n');
  const i = lines.findIndex((l) => l.includes('-->'));
  if (i < 0) return [];
  const [start, end] = lines[i].split('-->').map((s) => clock(s.trim().split(/\s+/)[0]));
  const text = joinText(lines.slice(i + 1).map((l) => l.replace(/<[^>]*>/g, '').trim()).filter(Boolean));
  const words = wordsIn(text);
  const single = words.length === 1;
  return text ? spread(words, start, end, {confidence: null, approximate: !single}) : [];
});

const jsonWords = (data) => {
  const list = Array.isArray(data) ? data : data.words ?? data.segments;
  if (!Array.isArray(list)) fail('a JSON timing file needs "words" or "segments"');
  return list.flatMap((item) => {
    if (Array.isArray(item.words)) return jsonWords(item.words);
    const text = String(item.text ?? item.word ?? '').trim();
    const confidence = item.confidence ?? item.probability ?? item.score;
    const extra = {confidence: Number.isFinite(confidence) ? confidence : null};
    if (!text) return [];
    return wordsIn(text).length > 1 ? spread(wordsIn(text), item.start, item.end, {...extra, approximate: true})
      : [{text, start: item.start, end: item.end, ...extra, approximate: !!item.approximate}];
  });
};

/** `content` of a timing file to [{text, start, end, confidence, approximate}] in order, in seconds. */
export const parseTimings = (content) => {
  const trimmed = String(content).replace(/^﻿/, '').trim();
  let words;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let data;
    try { data = JSON.parse(trimmed); } catch { fail('the timing file is not valid JSON'); }
    words = jsonWords(data);
  } else words = cueWords(trimmed);
  if (!words.length) fail('the timing file holds no timed words');
  let last = 0;
  for (const w of words) {
    if (!(Number.isFinite(w.start) && Number.isFinite(w.end) && w.start >= last - 0.001 && w.end >= w.start)) fail(`the timing of "${w.text}" is missing or out of order`);
    last = w.start;
  }
  return words;
};

/**
 * The line's words with times from `timings`. The line's wording is authoritative: every word of it is returned,
 * and one the file does not have is placed between its neighbours and marked approximate.
 */
export const alignWords = (text, timings, {seconds, minConfidence = 0.5} = {}) => {
  const words = wordsIn(text);
  const a = words.map(bare), b = timings.map((t) => bare(t.text));
  // Longest common subsequence, so inserted or missing words do not throw off the rest.
  const score = Array.from({length: a.length + 1}, () => new Int32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) score[i][j] = a[i] === b[j] ? score[i + 1][j + 1] + 1 : Math.max(score[i + 1][j], score[i][j + 1]);
  const match = new Array(a.length);
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) match[i++] = timings[j++];
    else if (score[i + 1][j] >= score[i][j + 1]) i++;
    else j++;
  }
  const limit = seconds ?? timings.at(-1)?.end ?? 0;
  const out = [];
  for (let i = 0; i < words.length; ) {
    const found = match[i];
    if (found) {
      const {start, end, confidence = null, approximate} = found;
      out.push({text: words[i++], start, end, confidence, approximate: !!approximate || (confidence !== null && confidence < minConfidence)});
      continue;
    }
    let j = i;
    while (j < words.length && !match[j]) j++;
    const from = out.at(-1)?.end ?? 0;
    const to = Math.max(from, match[j]?.start ?? limit);
    out.push(...spread(words.slice(i, j), from, to, {confidence: null, approximate: true}));
    i = j;
  }
  const matched = match.filter(Boolean).length;
  const coverage = words.length ? round(matched / words.length) : 0;
  const warnings = [];
  if (matched < words.length) warnings.push(`${words.length - matched} of ${words.length} words are not in the timing file; their times are approximate`);
  if (timings.length > matched) warnings.push(`${timings.length - matched} timed words do not appear in the line and were not used`);
  if (seconds !== undefined && timings.at(-1)?.end > seconds + 0.1) warnings.push('the timing file runs past the end of the recording');
  return {words: out, coverage, approximate: out.some((w) => w.approximate), warnings};
};

const SHAPES = [[/[bmp]/, 'closed'], [/[ouw]/, 'round'], [/[ei]/, 'wide'], [/[a]/, 'open'], [/[fv]/, 'teeth']];
// The nearest of the five shapes for each viseme of the Indic scripts.
const COARSE = {mm: 'closed', pp: 'closed', oh: 'round', oo: 'round', ee: 'wide', ih: 'wide', ss: 'wide', ch: 'round', th: 'open', aa: 'open', ff: 'teeth'};

/**
 * Mouth shapes over time from word timings, guessed from spelling. This is not lip-sync and says so: the
 * result is always marked approximate. Hindi and Gujarati words also give a `viseme` per shape; words in a
 * script the guess cannot read just open and close.
 */
export const mouthCues = (words) => {
  const cues = [];
  const add = (start, end, shape, viseme) => { if (end > start) cues.push({start: round(start), end: round(end), shape, ...(viseme ? {viseme} : {})}); };
  let at = 0;
  for (const word of words) {
    const letters = [...bare(word.text)];
    const shapes = letters.map((c) => SHAPES.find(([re]) => re.test(c))?.[1]).filter(Boolean);
    const indic = indicVisemes(word.text);
    const list = indic?.length ? indic : (shapes.length ? shapes : ['open', 'closed']).filter((s, i, all) => s !== all[i - 1]);
    add(at, word.start, 'rest');
    const step = (word.end - word.start) / list.length;
    list.forEach((shape, i) => add(word.start + i * step, word.start + (i + 1) * step, ...(indic?.length ? [COARSE[shape], shape] : [shape])));
    at = Math.max(at, word.end);
  }
  return {approximate: true, method: 'spelling-from-word-timings', cues};
};
