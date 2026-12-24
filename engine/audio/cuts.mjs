// Proposes jump cuts from a transcript: long silences, fillers and immediate restarts. It only proposes
// cutSourceRanges operations; applying them makes a new revision, so every cut can be undone.
// A range never takes part of a word, and pauses after a sentence are left longer.
import {EngineError} from '../schema.mjs';
import {sourceSpans} from '../timing.mjs';

const FILLERS = ['um', 'umm', 'uh', 'uhh', 'uhm', 'erm', 'hmm', 'mmm'];
// Said twice on purpose often enough that a repeat is not a mistake.
const INTENDED = new Set(['very', 'really', 'so', 'no', 'yes', 'many', 'much', 'more', 'bye', 'go', 'ha', 'that', 'had']);
const round = (t) => Math.round(t * 1000) / 1000;
// Combining marks stay: in Devanagari, Gujarati and other scripts they are the vowels, and without them different words
// would look like one word said twice.
const bare = (text) => text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}']/gu, '');

const NUMBERS = ['minSilence', 'keepPause', 'sentencePause'];
const SWITCHES = ['silences', 'fillers', 'repeats'];

/** The settings a caller may give, checked. Anything else is refused. */
export const cutOptions = (input = {}) => {
  const refuse = (why) => { throw new EngineError('BAD_REQUEST', `cuts: ${why}`); };
  if (!input || typeof input !== 'object' || Array.isArray(input)) refuse('options must be an object');
  for (const [key, value] of Object.entries(input)) {
    if (NUMBERS.includes(key)) { if (!Number.isFinite(value) || value < 0 || value > 30) refuse(`${key} is seconds, from 0 to 30`); }
    else if (SWITCHES.includes(key)) { if (typeof value !== 'boolean') refuse(`${key} is true or false`); }
    else if (key === 'fillerWords') { if (!Array.isArray(value) || value.length > 200 || !value.every((w) => typeof w === 'string' && w.length <= 40)) refuse('fillerWords is a list of words'); }
    else refuse(`"${key}" is not a setting`);
  }
  return input;
};

/**
 * `segments` are transcript segments in source time. Returns {ranges, ops, notes}; ops are filled in when
 * `sceneId` and `layerId` are given. `from` and `to` limit the proposal to the stretch a layer plays.
 */
export const proposeCuts = (segments, {from = 0, to = Infinity, minSilence = 0.8, keepPause = 0.35, sentencePause = 0.6, silences = true, fillers = true, repeats = true, fillerWords = FILLERS, sceneId, layerId} = {}) => {
  const notes = [];
  // Without word timings a whole segment counts as one word, so cuts fall only between segments.
  const units = segments.flatMap((s) => (s.words?.length ? s.words : [s]))
    .filter((w) => w.end > from && w.start < to).sort((a, b) => a.start - b.start);
  if (segments.some((s) => !s.words?.length)) notes.push('some segments have no word timings, so fillers inside them cannot be found');
  if (!units.length) return {ranges: [], ops: [], notes: ['no speech in this stretch']};

  const ends = [];
  units.reduce((max, u, i) => (ends[i] = Math.max(max, u.end)), from);
  const before = (i) => (i ? ends[i - 1] : from);
  const after = (i) => (i + 1 < units.length ? units[i + 1].start : to);
  const found = [];

  if (silences) {
    const lead = units[0].start - from;
    if (lead >= minSilence) found.push({from, to: units[0].start - keepPause / 2, reason: 'silence'});
    for (let i = 1; i < units.length; i++) {
      const a = ends[i - 1], b = units[i].start;
      const keep = /[.!?…।。？！]["')\]]?$/.test(units[i - 1].text) ? Math.max(sentencePause, keepPause) : keepPause;
      if (b - a >= minSilence && b - a - keep >= 0.2) found.push({from: a + keep / 2, to: b - keep / 2, reason: 'silence'});
    }
    if (Number.isFinite(to) && to - ends.at(-1) >= minSilence) found.push({from: ends.at(-1) + sentencePause / 2, to, reason: 'silence'});
  }
  if (fillers) {
    const list = new Set(fillerWords.map(bare).filter(Boolean));
    for (const [i, u] of units.entries()) {
      if (list.has(bare(u.text))) found.push({from: Math.max(before(i), u.start - 0.05), to: Math.min(after(i), u.end + 0.05), reason: 'filler', text: u.text});
    }
  }
  if (repeats) {
    for (let i = 0; i < units.length; ) {
      const n = [3, 2, 1].find((size) => i + 2 * size <= units.length
        && Array.from({length: size}, (_, k) => bare(units[i + k].text)).every((w, k) => w && w === bare(units[i + size + k].text))
        && !(size === 1 && INTENDED.has(bare(units[i].text)))
        && units[i + size].start - units[i + size - 1].end < 1);
      if (!n) { i++; continue; }
      const second = units[i + n].start;
      found.push({from: Math.max(before(i), units[i].start - 0.05), to: Math.max(units[i + n - 1].end, second - 0.05), reason: 'repeat', text: units.slice(i, i + n).map((u) => u.text).join(' ')});
      i += n;
    }
  }

  // A range is safe only if every word lies wholly inside or wholly outside it.
  const inside = (u, r) => u.start >= r.from - 0.001 && u.end <= r.to + 0.001;
  const safe = found.filter((r) => r.to - r.from >= 0.05 && units.every((u) => u.end <= r.from + 0.001 || u.start >= r.to - 0.001 || inside(u, r)));

  // cutSourceRanges drops kept pieces under 0.2 s. Such a sliver is merged away only when it holds no word;
  // otherwise the later cut is given up so the word survives.
  const wordBetween = (a, b) => units.some((u) => u.end > a + 0.001 && u.start < b - 0.001);
  const ranges = [];
  for (const r of safe.sort((a, b) => a.from - b.from).map((x) => ({...x}))) {
    const last = ranges.at(-1);
    const edge = last ? last.to : from;
    if (last && r.from <= last.to) { last.to = Math.max(last.to, r.to); last.reason = [...new Set([...last.reason.split('+'), r.reason])].join('+'); continue; }
    if (r.from - edge < 0.2) {
      if (wordBetween(edge, r.from)) continue;
      if (last) { last.to = r.to; last.reason = [...new Set([...last.reason.split('+'), r.reason])].join('+'); continue; }
      r.from = from;
    }
    ranges.push(r);
  }
  const tail = ranges.at(-1);
  if (tail && Number.isFinite(to) && to - tail.to < 0.2 && to > tail.to) {
    if (wordBetween(tail.to, to)) ranges.pop(); else tail.to = to;
  }
  const out = ranges.map((r) => ({...r, from: round(r.from), to: round(r.to)}));
  const ops = out.length && sceneId && layerId ? [{op: 'cutSourceRanges', sceneId, layerId, ranges: out.map(({from: a, to: b}) => ({from: a, to: b}))}] : [];
  if (out.some((r) => r.reason.includes('repeat'))) notes.push('review each repeat: saying something twice can be deliberate');
  return {ranges: out, ops, notes};
};

/** One proposal for every scene that plays this asset. */
export const proposeCutOps = (doc, assetId, options = {}) => {
  cutOptions(options);
  const segments = doc.transcripts?.[assetId]?.segments ?? [];
  const seen = new Set();
  const proposals = sourceSpans(doc, assetId).filter((s) => !seen.has(s.sceneId) && seen.add(s.sceneId))
    .map((s) => proposeCuts(segments, {...options, from: s.from, to: s.to, sceneId: s.sceneId, layerId: s.layerId}));
  return {ranges: proposals.flatMap((p) => p.ranges), ops: proposals.flatMap((p) => p.ops), notes: [...new Set(proposals.flatMap((p) => p.notes))]};
};
