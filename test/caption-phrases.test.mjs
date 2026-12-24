// Converted legacy episodes are captioned in their recorded phrases, in every export and after edits.
// Text files only; nothing is recorded, drawn or listened to.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createEngine} from '../engine/index.mjs';
import {validateDocument} from '../engine/schema.mjs';
import {textExport} from '../engine/text-export.mjs';
import {captionCues, captionPhrases} from '../engine/timing.mjs';
import {partFrames} from '../src/timeline/audio.ts';
import {cuesFor, sliceScene} from '../src/timeline/plan.ts';

const LINE = 'The seed waits in the dark soil, and then one warm morning it opens.';
const PHRASES = [{text: 'The seed waits in the dark soil,', start: 0, end: 2.4}, {text: 'and then one warm morning it opens.', start: 2.4, end: 5.3}];
const WORDS = LINE.split(' ').map((text, i) => ({text, start: i * 0.35, end: i * 0.35 + 0.3}));

const episode = async (t, {take = true, cues = PHRASES, say = LINE, look} = {}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-phrases-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const put = (file, value) => { mkdirSync(path.dirname(path.join(dir, file)), {recursive: true}); writeFileSync(path.join(dir, file), JSON.stringify(value)); };
  put('episode/project.json', {title: 'T', subject: 's', audience: 'all', language: 'en'});
  put('episode/episode.json', {episode: 'one', take: 'v1', scenes: [{id: 'a', template: 'closing', say: [say], props: {title: 'Bye'}}]});
  if (take) {
    put('sounds/episodes/one/v1/narration.json', {voice: 'am_puck', scenes: {a: [{say, file: 'a-1.wav', seconds: 5, ...(cues ? {cues} : {})}]}});
    put('sounds/episodes/one/v1/a-1.wav', 'stand-in');
  }
  const engine = createEngine({dir: path.join(dir, 'projects'), deps: {inspect: async () => ({kind: 'audio', duration: 5}), publicDir: path.join(dir, 'sounds')}});
  const made = await engine.importEpisode(path.join(dir, 'episode'), {look});
  const project = () => engine.getProject(made.projectId);
  return {engine, id: made.projectId, unmapped: made.unmapped, project, edit: (ops) => engine.applyEdit(made.projectId, ops)};
};
const spans = (cues) => cues.map((c) => [c.text, c.start, c.end]);

test('recorded phrases time the captions, the same on screen and in every export', async (t) => {
  const {project, unmapped} = await episode(t);
  const {doc} = project();
  assert.deepEqual(validateDocument(doc), []);
  const at = doc.timeline.scenes[0].narration[0].at;
  const expected = [[PHRASES[0].text, at, at + 2.4], [PHRASES[1].text, at + 2.4, at + 5.3]].map(([x, a, b]) => [x, +a.toFixed(3), +b.toFixed(3)]);
  assert.deepEqual(spans(captionCues(doc)), expected);
  assert.deepEqual(cuesFor(doc), captionCues(doc));
  assert.deepEqual(sliceScene(doc, 'a').cues.map((c) => c.text), PHRASES.map((p) => p.text));
  for (const file of ['captions.srt', 'captions.vtt', 'transcript.txt']) {
    const text = textExport(project(), file);
    for (const p of PHRASES) assert.ok(text.split('\n').includes(p.text), `${file}: ${text}`);
  }
  assert.ok(unmapped.some((m) => /legacy phrases/.test(m)));
});

test('without a take, or without stored phrases, a line is split by the legacy rule and timed by length', async (t) => {
  for (const options of [{take: false}, {cues: null}]) {
    const {project} = await episode(t, options);
    const {doc} = project();
    assert.deepEqual(validateDocument(doc), []);
    const cues = captionCues(doc);
    assert.deepEqual(cues.map((c) => c.text), captionPhrases(LINE));
    assert.equal(cues.length, 2);
    assert.equal(cues[0].end, cues[1].start);
    assert.deepEqual(captionCues(doc), cues);
  }
  assert.deepEqual(captionPhrases('One. Two?'), ['One.', 'Two?']);
});

test('subtitle times that cannot be used are dropped, and the episode still converts', async (t) => {
  const {project} = await episode(t, {cues: [{text: PHRASES[0].text, start: 0}, PHRASES[1]]});
  const {doc} = project();
  assert.deepEqual(validateDocument(doc), []);
  assert.deepEqual(captionCues(doc).map((c) => c.text), captionPhrases(LINE));
});

test('an ordinary line keeps one cue, and a reworded or re-recorded line drops old times', async (t) => {
  const {project, edit} = await episode(t);
  edit([{op: 'updateNarration', sceneId: 'a', lineId: 'a-n1', changes: {text: 'Something else entirely was said here instead, much later that day.'}}]);
  const cues = captionCues(project().doc);
  assert.equal(cues.map((c) => c.text).join(' '), 'Something else entirely was said here instead, much later that day.');
  assert.ok(cues.length === 2 && cues.every((c) => c.end > c.start));
  edit([{op: 'updateNarration', sceneId: 'a', lineId: 'a-n1', changes: {phrases: null}}]);
  assert.equal(captionCues(project().doc).length, 1);
});

test('split, trim and move keep every word once, with no stray cues', async (t) => {
  // A legacy-drawn scene cannot be split, so this uses plain layers.
  const {project, edit} = await episode(t, {look: 'layers'});
  const {doc} = project();
  const assetId = doc.timeline.scenes[0].narration[0].assetId;
  const at = doc.timeline.scenes[0].narration[0].at;
  edit([{op: 'setTranscript', assetId, segments: [{start: 0, end: 5, text: LINE, words: WORDS}]}]);
  // Cut inside the second phrase, in the gap after "one" (word 10).
  const cut = +(at + 10 * 0.35 - 0.025).toFixed(3);
  edit([{op: 'splitScene', sceneId: 'a', at: cut, newId: 'b'}]);
  const split = project().doc;
  const [head, tail] = split.timeline.scenes.map((s) => s.narration[0]);
  assert.equal(head.assetId, assetId);
  assert.equal(tail.in, head.out);
  const cues = captionCues(split);
  assert.equal(cues.map((c) => c.text).join(' '), LINE);
  assert.equal(cues.length, 3);
  assert.ok(cues.every((c, i) => c.end - c.start > 0.1 && (!i || c.start >= cues[i - 1].end - 0.001)), JSON.stringify(cues));
  assert.equal(cues[1].end, cut);
  assert.equal(cues[2].start, cut);

  edit([{op: 'moveScene', sceneId: 'b', index: 0}]);
  const moved = captionCues(project().doc);
  assert.deepEqual(moved.map((c) => c.text), [cues[2].text, cues[0].text, cues[1].text]);
  assert.equal(moved[0].start, 0);

  edit([{op: 'trimScene', sceneId: 'a', from: 0, to: +(at + 7 * 0.35).toFixed(3), allowRemoval: true}]);
  const trimmed = captionCues(project().doc);
  assert.deepEqual(trimmed.map((c) => c.text), [cues[2].text, PHRASES[0].text]);
});

test('word times of the recording place the fallback phrases', async (t) => {
  const {project, edit} = await episode(t, {cues: null});
  const {doc} = project();
  const line = doc.timeline.scenes[0].narration[0];
  edit([{op: 'setTranscript', assetId: line.assetId, segments: [{start: 0, end: 5, text: LINE, words: WORDS}]}]);
  const [first, second] = captionCues(project().doc);
  assert.equal(second.start, +(line.at + 7 * 0.35).toFixed(3));
  assert.equal(first.end, second.start);
});

test('the two halves of a divided line meet on one frame in preview', () => {
  const fps = 30;
  for (const [start, at] of [[0.6, 1.0172], [0.317, 2.55], [1.0833, 0.7167], [0.6, 3.475]]) {
    const head = partFrames({}, start, start + at, fps), tail = partFrames({in: at}, start + at, start + 5, fps);
    assert.equal(head.from + head.frames, tail.from);
    // The second half carries on from the source frame the first stopped at.
    assert.ok(Math.abs(tail.trimBefore - (head.trimBefore + head.frames)) <= (head.trimBefore ? 0 : 1), JSON.stringify([head, tail]));
  }
});
