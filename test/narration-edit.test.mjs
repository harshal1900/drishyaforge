// Narration through splits, trims and cuts, and the source-to-edited time map. Plain objects only.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cutNarration, splitNarration, trimNarration} from '../engine/narration-edit.mjs';
import {sourceTimeMap, toEditedTimes, unheardWords} from '../engine/timing.mjs';

const text = (lines) => lines.map((l) => l.text).join(' ');
const code = {code: 'OP_INVALID'};

test('a split keeps every word, with or without start times', () => {
  const lines = [{id: 'a', text: 'one two three four'.repeat(1), pauseAfter: 0.2}, {id: 'b', text: 'five six'}];
  for (const at of [0.3, 0.6, 1.1, 2]) {
    const {first, second} = splitNarration(lines, 4, at);
    assert.equal(text([...first, ...second]), text(lines), `at ${at}`);
  }
  // The second line starts after the first even though it does not say when.
  const {first, second} = splitNarration(lines, 4, 1.3);
  assert.deepEqual(first.map((l) => l.id), ['a']);
  assert.equal(second[0].at, 0.1);
});

test('a recording without word timings is never cut in two', () => {
  const lines = [{id: 'a', text: 'hello', assetId: 'x', seconds: 2}, {id: 'b', text: 'there', assetId: 'y', seconds: 1}];
  assert.throws(() => splitNarration(lines, 4, 1), code);
  assert.throws(() => trimNarration(lines, 4, 0, 2.5), code);
  assert.deepEqual(splitNarration(lines, 4, 2).second.map((l) => [l.id, l.at]), [['b', 0]]);
});

test('a trim that would lose words needs acceptance and lists them', () => {
  const lines = [{id: 'a', text: 'alpha beta'}, {id: 'b', text: 'gamma'}];
  assert.throws(() => trimNarration(lines, 4, 0, 1), code);
  const {lines: kept, removed} = trimNarration(lines, 4, 0, 1, {allowRemoval: true});
  assert.equal(`${text(kept)} ${text(removed)}`, 'alpha beta gamma');
});

test('cuts move lines to the piece they start in or refuse', () => {
  const lines = [{id: 'a', text: 'x', seconds: 1}, {id: 'b', text: 'y', at: 3, seconds: 1}];
  assert.deepEqual(cutNarration(lines, 6, [2, 3]).map((p) => p.map((l) => [l.id, l.at])), [[['a', 0]], [['b', 1]]]);
  assert.throws(() => cutNarration(lines, 6, [0.5, 4]), code);
});

test('source times map to the edit and unheard words are listed', () => {
  const words = [{text: 'keep', start: 0, end: 1}, {text: 'half', start: 1.8, end: 2.4}, {text: 'gone', start: 3, end: 3.5}, {text: 'later', start: 5, end: 5.5}];
  const scene = (id, duration, extra) => ({id, duration, layers: [{id: `${id}v`, type: 'video', assetId: 'c', ...extra}]});
  const doc = {timeline: {scenes: [scene('a', 2, {}), scene('b', 1, {in: 4, speed: 2})]}, transcripts: {c: {segments: [{start: 0, end: 5.5, text: '', words}]}}};
  assert.deepEqual(sourceTimeMap(doc, 'c').map((s) => [s.sourceFrom, s.sourceTo, s.start, s.end]), [[0, 2, 0, 2], [4, 6, 2, 3]]);
  assert.deepEqual(toEditedTimes(doc, 'c', 5), [2.5]);
  assert.deepEqual(toEditedTimes(doc, 'c', 3), []);
  const {removed, clipped} = unheardWords(doc, 'c');
  assert.deepEqual([removed.map((w) => w.text), clipped.map((w) => w.text)], [['gone'], ['half']]);
});
