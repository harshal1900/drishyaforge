// Direction and text measures for right-to-left and other scripts. Pure functions, no drawing.
import assert from 'node:assert/strict';
import test from 'node:test';
import {cutWord, flexSide, textDirection, textWidth} from '../src/timeline/direction.ts';
import {fitText, wrapCues} from '../src/timeline/layout.ts';

test('the first letter decides the direction', () => {
  assert.equal(textDirection('مرحبا بالعالم'), 'rtl');
  assert.equal(textDirection('שלום'), 'rtl');
  assert.equal(textDirection('2026: "שלום" from DrishyaForge'), 'rtl');
  assert.equal(textDirection('Hello مرحبا'), 'ltr');
  assert.equal(textDirection('42 %'), 'ltr');
  assert.equal(textDirection(undefined), 'ltr');
});

test('a chosen side stays that side of the picture', () => {
  assert.deepEqual(['left', 'center', 'right'].map((a) => flexSide(a, 'ltr')), ['flex-start', 'center', 'flex-end']);
  assert.deepEqual(['left', 'center', 'right'].map((a) => flexSide(a, 'rtl')), ['flex-end', 'center', 'flex-start']);
});

test('vowel points take no room and words are not cut apart from their marks', () => {
  assert.equal(textWidth('hello'), 5);
  assert.equal(textWidth('שָׁלוֹם'), 4);
  assert.equal(textWidth('日本'), 3.6);
  assert.deepEqual(cutWord('e\u0301t', 1), ['e\u0301', 't']);
  assert.deepEqual(cutWord('a😀b', 2), ['a😀', 'b']);
  assert.deepEqual(cutWord('abc', 2), ['ab', 'c']);
  const rect = {w: 400, h: 200};
  assert.equal(fitText('שָׁלוֹם שָׁלוֹם', rect, 60), fitText('שלום שלום', rect, 60));
  assert.equal(wrapCues([{start: 0, end: 1, text: 'שָׁלוֹם שָׁלוֹם שָׁלוֹם שָׁלוֹם'}], 10).length, 1);
});
