// Moving narration lines through a split, trim or jump cut without losing words. A start time left unsaid is
// worked out before the edit. Text not yet recorded is divided at a word by estimate. A recording is divided only
// where its own word timings (the transcript of its asset) show a gap; each half then plays part of the file:
// `in` and `out` are seconds of the recording, present only where it was cut, and `seconds` is what is played.
import {alignWords} from './audio/word-timings.mjs';
import {narrationLayout} from './narration-layout.mjs';
import {EngineError} from './schema.mjs';
import {textUnits} from './text-break.mjs';

const round = (t) => Math.round(t * 1000) / 1000;
const fail = (message, details) => { throw new EngineError('OP_INVALID', message, details); };
const isRecorded = (line) => !!line.assetId || line.seconds !== undefined;
const byId = (assets) => new Map(assets.map((a) => [a.id, a]));

// Words as the line spelled them: a space only where it had one.
const join = (words) => words.map((w, i) => (i && w.space ? ' ' : '') + w.text).join('');

// How far a cut may reach into a word: under the length of the fade applied there.
const TOLERANCE = 0.02;
const bare = (text) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}']/gu, '');
/** The words of a text, without the punctuation and case that do not change what is said. */
const wording = (text) => textUnits(text ?? '', {words: true}).map((u) => bare(u.text)).filter(Boolean).join(' ');

/** Timed words of a recording's transcript that fall in the part `line` plays, in seconds of the file. */
export const playedWords = (transcript, line) => (transcript?.segments ?? []).flatMap((s) => s.words ?? []).filter((w) => {
  const mid = (w.start + w.end) / 2;
  return mid >= (line.in ?? 0) && mid < (line.out ?? Infinity);
});

/**
 * Where the recording of a laid-out line can be cut. `points` are scene times of the word gaps; `at(t)` gives
 * {head, tail, headText, tailText} for a cut at scene time `t`, or null when no measured word boundary is there.
 */
const recordingCuts = ({line, start, seconds, measured}, transcripts) => {
  const from = line.in ?? 0, to = line.out ?? round(from + seconds);
  // Without the recording's length, the second part would end at a length guessed from the text.
  const heard = line.assetId && measured !== false ? playedWords(transcripts?.[line.assetId], line) : [];
  const units = textUnits(line.text, {words: true});
  const timed = heard.length ? alignWords(line.text, heard).words : [];
  const words = [];
  let leading = [];
  for (const [i, unit] of units.entries()) {
    // Punctuation on its own stays with the word before it.
    if (!bare(unit.text)) { (words.at(-1)?.units ?? leading).push(unit); continue; }
    words.push({units: [...leading, unit], ...timed[i]});
    leading = [];
  }
  const inWord = (s) => heard.some((w) => s > w.start + TOLERANCE && s < w.end - TOLERANCE);
  const gaps = !timed.length || !words.length ? [] : Array.from({length: words.length + 1}, (_, i) => ({
    i, lo: i ? words[i - 1].end : from, hi: i < words.length ? words[i].start : to,
    sure: !words[i - 1]?.approximate && !words[i]?.approximate,
  })).filter((g) => g.sure && g.hi >= g.lo - TOLERANCE);
  return {
    points: gaps.filter((g) => g.i > 0 && g.i < words.length && !inWord((g.lo + g.hi) / 2)).map((g) => round(start + (g.lo + g.hi) / 2 - from)),
    at: (t) => {
      const s = round(from + t - start);
      const gap = !inWord(s) && gaps.find((g) => s >= g.lo - TOLERANCE && s <= g.hi + TOLERANCE);
      if (!gap) return null;
      const headText = join(words.slice(0, gap.i).flatMap((w) => w.units)), tailText = join(words.slice(gap.i).flatMap((w) => w.units));
      const {pauseAfter, ...rest} = line;
      return {
        headText, tailText,
        head: headText ? {...(tailText ? rest : line), text: headText, out: s, seconds: round(s - from)} : null,
        tail: tailText ? {...line, text: tailText, in: s, seconds: round(to - s)} : null,
      };
    },
  };
};

/** The two halves of a recorded line cut at scene time `t`, or an error naming the safe points. */
const divide = (item, t, transcripts, doing) => {
  const cuts = recordingCuts(item, transcripts);
  const parts = cuts.at(t);
  if (parts) return parts;
  const {line, start, end} = item;
  const safe = [start, ...cuts.points, end];
  const why = cuts.points.length ? 'no measured word boundary is there' : 'it has no measured word timings (transcribe or align it first)';
  fail(`${doing} at ${t} s would cut the recording of line "${line.id}" (${start} to ${end} s): ${why}; safe points: ${safe.join(', ')} s`, [{path: line.id, message: `safe split points: ${safe.join(', ')}`}]);
};

/**
 * Keeps a changed line from holding offsets into words or a file it no longer has. A new recording drops the old
 * cut and length; new wording on a line that plays part of a file leaves it to be recorded again.
 */
export const freshenTake = (old, next) => {
  // Phrase times belong to one recording.
  if (old?.phrases && next.phrases && next.assetId !== old.assetId) next.phrases = [];
  if (!old || next.in !== old.in || next.out !== old.out) return next;
  const cut = old.in !== undefined || old.out !== undefined;
  const rerecorded = next.assetId !== old.assetId;
  if (!rerecorded && !(cut && wording(next.text) !== wording(old.text))) return next;
  if (!rerecorded) delete next.assetId;
  delete next.in;
  delete next.out;
  if (next.seconds === old.seconds) delete next.seconds;
  return next;
};

/** Words of an unrecorded line with estimated scene times, each taking its share of the characters. */
const estimatedWords = ({line, start, seconds}) => {
  const words = textUnits(line.text, {words: true});
  const total = words.reduce((n, w) => n + w.text.length + 1, 0) || 1;
  let at = start;
  return words.map(({text, space}) => {
    const from = at;
    at += (seconds * (text.length + 1)) / total;
    return {text, space, mid: (from + at) / 2};
  });
};

/**
 * `lines` of a scene `whole` seconds long, divided at `at`. Every word ends up in `first` or `second`.
 * `newId(id)` names the second half of a divided line. `assets` and `transcripts` are the document's, for the
 * lengths and word timings of recordings. Returns {first, second, warnings}.
 */
export const splitNarration = (lines = [], whole, at, {newId = (id) => `${id}-b`.slice(0, 64), assets = [], transcripts} = {}) => {
  const first = [], second = [], warnings = [];
  for (const item of narrationLayout({duration: whole, narration: lines}, byId(assets))) {
    const {line, start, end} = item;
    const later = (changes = {}) => second.push({...line, ...changes, at: round(Math.max(0, start - at))});
    if (start >= at - 0.001) { later(); continue; }
    if (end <= at + 0.001) { first.push({...line}); continue; }
    if (isRecorded(line)) {
      const {head, tail} = divide(item, at, transcripts, 'splitting');
      if (head) first.push(head);
      if (tail) second.push({...tail, id: head ? newId(line.id) : line.id, at: 0});
      continue;
    }
    const words = estimatedWords(item);
    const head = words.filter((w) => w.mid < at), tail = words.slice(head.length);
    if (!head.length) { later(); continue; }
    if (!tail.length) { first.push({...line}); continue; }
    const {pauseAfter, ...rest} = line;
    first.push({...rest, text: join(head)});
    second.push({...line, id: newId(line.id), text: join(tail), at: 0});
    warnings.push(`line "${line.id}" was divided at an estimated word boundary; check the wording of both halves`);
  }
  return {first, second, warnings};
};

/**
 * The lines left when only `from` to `to` seconds of a scene are kept. Anything that would be lost is an error
 * unless `allowRemoval` says the person accepted it, and then it is listed in `removed`.
 */
export const trimNarration = (lines = [], whole, from, to, {allowRemoval = false, assets = [], transcripts} = {}) => {
  const kept = [], removed = [];
  for (const item of narrationLayout({duration: whole, narration: lines}, byId(assets))) {
    const {line, start, end} = item;
    const place = (changes = {}) => kept.push({...line, ...changes, ...(from > 0 || line.at !== undefined ? {at: round(Math.max(0, start - from))} : {})});
    if (start >= from - 0.001 && end <= to + 0.001) { place(); continue; }
    if (end <= from + 0.001 || start >= to - 0.001) { removed.push({lineId: line.id, text: line.text}); continue; }
    if (isRecorded(line)) {
      let rest = item;
      const lost = [];
      if (start < from - 0.001) {
        const parts = divide(rest, from, transcripts, 'trimming');
        lost.push(parts.headText);
        rest = parts.tail && {line: parts.tail, start: from, end, seconds: parts.tail.seconds};
      }
      if (rest && rest.end > to + 0.001) {
        const parts = divide(rest, to, transcripts, 'trimming');
        lost.push(parts.tailText);
        rest = parts.head && {line: parts.head};
      }
      for (const text of lost.filter(Boolean)) removed.push({lineId: line.id, text});
      if (rest) place(rest.line);
      continue;
    }
    const words = estimatedWords(item);
    const inside = words.filter((w) => w.mid >= from && w.mid < to);
    const lost = words.filter((w) => !inside.includes(w));
    if (lost.length) removed.push({lineId: line.id, text: join(lost)});
    if (inside.length) place({text: join(inside)});
  }
  if (removed.length && !allowRemoval) fail(`this trim would remove narration (set allowRemoval to accept): ${removed.map((r) => `"${r.text}"`).join(', ')}`, removed.map((r) => ({path: r.lineId, message: r.text})));
  return {lines: kept, removed};
};

/**
 * Narration of a scene that jump cuts turn into pieces of `durations` seconds. Each line goes to the piece in
 * which it starts. A recording that runs on is divided between pieces at a measured word gap; anything else must
 * finish where it starts, or the cut is refused. Returns one list of lines per piece.
 */
export const cutNarration = (lines = [], whole, durations, {newId = (id, i) => `${id}-c${i}`.slice(0, 64), assets = [], transcripts} = {}) => {
  const edges = durations.reduce((list, d) => [...list, round(list.at(-1) + d)], [0]);
  const pieces = durations.map(() => []);
  for (const item of narrationLayout({duration: whole, narration: lines}, byId(assets))) {
    let rest = item;
    let i = durations.findIndex((_, k) => rest.start < edges[k + 1] - 0.001);
    const put = (line, start) => pieces[i].push({...line, at: round(Math.max(0, start - edges[i]))});
    while (rest && i >= 0 && i + 1 < durations.length && rest.end > edges[i + 1] + 0.001 && isRecorded(rest.line)) {
      const {head, tail} = divide(rest, edges[i + 1], transcripts, 'cutting');
      if (head) put(head, rest.start);
      rest = tail && {line: {...tail, id: head ? newId(item.line.id, i + 1) : rest.line.id}, start: edges[i + 1], end: rest.end, seconds: tail.seconds};
      i++;
    }
    if (!rest) continue;
    if (i < 0 || rest.end > edges[i + 1] + 0.001) fail(`after these cuts line "${rest.line.id}" (${rest.start} to ${rest.end} s) no longer fits one piece; move or shorten it first, or cut less`);
    put(rest.line, rest.start);
  }
  return pieces;
};
