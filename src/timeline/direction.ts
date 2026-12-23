// Writing direction and text measures for scripts other than left-to-right Latin. No React or Remotion here.

export type Direction = 'ltr' | 'rtl';
export type Align = 'left' | 'center' | 'right';

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u;
const LETTER = /\p{L}/u;

/** By the first letter that has a direction (the Unicode rule for plain text); digits and punctuation have none. */
export const textDirection = (text: unknown): Direction => {
  for (const char of String(text ?? '')) if (LETTER.test(char)) return RTL.test(char) ? 'rtl' : 'ltr';
  return 'ltr';
};

/** Where a flex row puts its items so that `align` means the same side of the picture in either direction. */
export const flexSide = (align: Align, direction: Direction) =>
  (align === 'center' ? 'center' : (align === 'left') === (direction === 'ltr') ? 'flex-start' : 'flex-end');

const MARK = /[\p{Mn}\p{Me}\p{Cf}]/u;
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}]/u;
/** A word's width in average Latin glyphs: vowel points and direction marks take none, ideographs about two. */
export const textWidth = (word: string) => {
  let width = 0;
  for (const char of word) if (!MARK.test(char)) width += WIDE.test(char) && !/[©®™]/.test(char) ? 1.8 : 1;
  return width;
};

/** Cuts a word after about `count` UTF-16 units without separating a letter from its marks or halving a pair. */
export const cutWord = (word: string, count: number): [string, string] => {
  let at = Math.max(0, Math.min(word.length, count));
  while (at > 0 && at < word.length && (/[\udc00-\udfff]/.test(word[at]) || MARK.test(word[at]))) at++;
  return [word.slice(0, at), word.slice(at)];
};
