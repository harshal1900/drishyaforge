// Where text may be broken into lines and joined again, for Chinese, Japanese and Korean beside spaced scripts.
// The renderer, layout estimates and caption grouping all use these rules. Pure functions, no drawing.

const graphemes = new Intl.Segmenter(undefined, {granularity: 'grapheme'});
const wordParts = new Intl.Segmenter(undefined, {granularity: 'word'});

// East Asian Width "Wide" and "Fullwidth" (UAX #11), as ranges. Halfwidth kana and jamo are not in them.
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1b000}-\u{1b16f}\u{20000}-\u{3fffd}]/u;
const MARK = /[\p{Mn}\p{Me}\p{Cf}]/u;
const HANGUL = /\p{Script=Hangul}/u;
// Scripts written without spaces between words, their punctuation and fullwidth forms. Hangul is not one.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\u3000-\u303f\u30a0-\u30ff\uff00-\uff9f\uffe0-\uffe6]/u;

// Kinsoku: characters that may not start a line, and characters that may not end one (JIS X 4051 and CLReq).
const NO_START = new Set('、。，．,.!?！？:：;；)]}）］｝〕〉》」』】〙〗〟’”»‐゠〜～・…‥—ー々〻ゝゞヽヾぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ‼⁇⁈⁉％%℃°｡｣､･ｰｧｨｩｪｫｬｭｮｯﾞﾟ');
const NO_END = new Set('([{（［｛〔〈《「『【〘〖〝‘“«｢￥＄$£¥');

/** Whether the text holds anything written without spaces between words. */
export const hasUnspaced = (text) => UNSPACED.test(String(text ?? ''));

/** Width in average Latin glyphs: combining marks take none, wide characters and emoji 1.8. */
export const textWidth = (text) => {
  let width = 0;
  for (const {segment} of graphemes.segment(String(text))) {
    const emoji = /\p{Extended_Pictographic}/u.test(segment) && !/^[©®™]/.test(segment);
    if (emoji) { width += 1.8; continue; }
    for (const char of segment) if (!MARK.test(char)) width += WIDE.test(char) ? 1.8 : 1;
  }
  return width;
};

const mayBreak = (before, after) => {
  if (NO_END.has(before) || NO_START.has(after[0])) return false;
  const a = before, b = after[0];
  // Korean breaks at spaces only, also where a Korean particle follows Chinese characters.
  if (HANGUL.test(a) || HANGUL.test(b)) return false;
  return UNSPACED.test(a) || UNSPACED.test(b);
};

/** The pieces of a run without spaces that stay whole. */
const pieces = (run, by) => {
  if (!UNSPACED.test(run)) return [run];
  const out = [];
  let last = '';
  for (const {segment} of by.segment(run)) {
    if (out.length && !mayBreak(last, segment)) out[out.length - 1] += segment;
    else out.push(segment);
    last = [...graphemes.segment(segment)].at(-1).segment;
  }
  return out;
};

/**
 * `text` as [{text, space}]: units that are not broken across lines, `space` saying whether a space preceded the
 * unit. With `words`, Chinese and Japanese are kept in whole words too (for word-by-word animation).
 * No-break spaces stay inside a unit.
 */
export const textUnits = (text, {words = false} = {}) =>
  String(text ?? '').split(/[^\S\u00a0\u202f\ufeff]+/).filter(Boolean)
    .flatMap((run, i) => pieces(run, words ? wordParts : graphemes).map((piece, j) => ({text: piece, space: i > 0 && j === 0})));

/**
 * Greedy lines of at most `perLine` widths; a single unit longer than that has a line to itself. `widthOf` and `space`
 * measure in the same units as `perLine`: by default average glyphs, or measured ems when a font is at hand.
 */
export const breakLines = (text, perLine, widthOf = textWidth, space = 1) => String(text ?? '').split('\n').flatMap((paragraph) => {
  const lines = [''];
  let used = 0;
  for (const unit of textUnits(paragraph)) {
    const gap = used && unit.space ? space : 0, width = widthOf(unit.text);
    if (used && used + gap + width > perLine) { lines.push(unit.text); used = width; }
    else { lines[lines.length - 1] += (gap ? ' ' : '') + unit.text; used += gap + width; }
  }
  return lines;
});

/** Whether a space belongs between two pieces of one sentence: not beside Chinese or Japanese writing. */
export const spaceBetween = (before, after) => {
  const a = [...String(before)].at(-1) ?? '', b = [...String(after)][0] ?? '';
  return !!a && !!b && !(!HANGUL.test(a) && !HANGUL.test(b) && (UNSPACED.test(a) || UNSPACED.test(b)));
};

/** Transcript words or subtitle lines put back together. */
export const joinText = (parts) => parts.reduce((all, part) => (all ? `${all}${spaceBetween(all, part) ? ' ' : ''}${part}` : String(part)), '');
