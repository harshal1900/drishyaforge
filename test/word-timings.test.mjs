// Timing files to word times and mouth cues. Strings only.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {alignWords, mouthCues, parseTimings} from '../engine/audio/word-timings.mjs';

test('supplied JSON keeps confidence and marks what is guessed', () => {
  const timings = parseTimings(JSON.stringify({segments: [{words: [{word: 'Hello', start: 0, end: 0.4, probability: 0.9}, {word: 'world', start: 1, end: 1.4, probability: 0.2}]}]}));
  const {words, coverage, warnings} = alignWords('Hello big world.', timings, {seconds: 1.5});
  assert.deepEqual(words.map((w) => [w.text, w.start, w.approximate]), [['Hello', 0, false], ['big', 0.4, true], ['world.', 1, true]]);
  assert.equal(words[0].confidence, 0.9);
  assert.equal(coverage, 0.667);
  assert.equal(warnings.length, 1);
});

test('subtitle cues are divided among their words and marked approximate', () => {
  const words = parseTimings('1\n00:00:01,000 --> 00:00:02,000\nab cd\n');
  assert.deepEqual(words.map((w) => [w.start, w.end, w.approximate]), [[1, 1.5, true], [1.5, 2, true]]);
  assert.equal(parseTimings('WEBVTT\n\n00:01.000 --> 00:01.500\nhi\n')[0].approximate, false);
});

test('bad files are refused', () => {
  for (const bad of ['{', '{"a":1}', 'no cues here', '[{"text":"a","start":2,"end":1}]']) assert.throws(() => parseTimings(bad), {code: 'BAD_REQUEST'});
});

test('mouth cues follow the words and say they are approximate', () => {
  const {approximate, cues} = mouthCues([{text: 'mo', start: 0.5, end: 0.7}, {text: 'नम', start: 1, end: 1.2}]);
  assert.equal(approximate, true);
  assert.deepEqual(cues.map((c) => c.shape), ['rest', 'closed', 'round', 'rest', 'wide', 'open', 'closed']);
  // A script with no spelling guide just opens and closes.
  assert.deepEqual(mouthCues([{text: '你好', start: 0, end: 1}]).cues.map((c) => c.shape), ['open', 'closed']);
});
