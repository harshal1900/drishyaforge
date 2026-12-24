// Moving narration lines through a split, trim or jump cut without losing words. A start time left unsaid is
// worked out before the edit. Text not yet recorded is divided at a word; a recording cannot be divided here.
import {narrationLayout} from './narration-layout.mjs';
import {EngineError} from './schema.mjs';
import {textUnits} from './text-break.mjs';

const round = (t) => Math.round(t * 1000) / 1000;
const fail = (message, details) => { throw new EngineError('OP_INVALID', message, details); };
const isRecorded = (line) => !!line.assetId || line.seconds !== undefined;

// Words as the line spelled them: a space only where it had one.
const join = (words) => words.map((w, i) => (i && w.space ? ' ' : '') + w.text).join('');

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
 * `newId(id)` names the second half of a divided line. Returns {first, second, warnings}.
 */
export const splitNarration = (lines = [], whole, at, {newId = (id) => `${id}-b`.slice(0, 64)} = {}) => {
  const first = [], second = [], warnings = [];
  for (const item of narrationLayout({duration: whole, narration: lines})) {
    const {line, start, end} = item;
    const later = (changes = {}) => second.push({...line, ...changes, at: round(Math.max(0, start - at))});
    if (start >= at - 0.001) { later(); continue; }
    if (end <= at + 0.001) { first.push({...line}); continue; }
    if (isRecorded(line)) {
      // The estimate is not good enough to cut a recording: the caller must pick a gap between lines.
      fail(`splitting at ${at} s would cut the recording of line "${line.id}" (${start} to ${end} s); split at ${end} s or at ${start} s instead`, [{path: line.id, message: `safe split points: ${start}, ${end}`}]);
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
export const trimNarration = (lines = [], whole, from, to, {allowRemoval = false} = {}) => {
  const kept = [], removed = [];
  for (const item of narrationLayout({duration: whole, narration: lines})) {
    const {line, start, end} = item;
    const place = (changes = {}) => kept.push({...line, ...changes, ...(from > 0 || line.at !== undefined ? {at: round(Math.max(0, start - from))} : {})});
    if (start >= from - 0.001 && end <= to + 0.001) { place(); continue; }
    if (end <= from + 0.001 || start >= to - 0.001) { removed.push({lineId: line.id, text: line.text}); continue; }
    if (isRecorded(line)) fail(`trimming to ${from}-${to} s would cut the recording of line "${line.id}" (${start} to ${end} s); keep all of it or remove the line first`);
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
 * which it starts and must finish there; otherwise the cut is refused. Returns one list of lines per piece.
 */
export const cutNarration = (lines = [], whole, durations) => {
  const edges = durations.reduce((list, d) => [...list, round(list.at(-1) + d)], [0]);
  const pieces = durations.map(() => []);
  for (const {line, start, end} of narrationLayout({duration: whole, narration: lines})) {
    const i = durations.findIndex((_, k) => start < edges[k + 1] - 0.001);
    if (i < 0 || end > edges[i + 1] + 0.001) fail(`after these cuts line "${line.id}" (${start} to ${end} s) no longer fits one piece; move or shorten it first, or cut less`);
    pieces[i].push({...line, at: round(Math.max(0, start - edges[i]))});
  }
  return pieces;
};
