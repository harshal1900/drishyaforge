// Timing generated speech against its text, and mouth shapes for Hindi and Gujarati. The sound here is a tone
// written by the test and the tools are stand-ins: no speech is synthesised or recognised.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {alignSpeech, decodeWav, estimateWords, speechSpans} from '../engine/audio/speech-align.mjs';
import {indicVisemes} from '../engine/audio/visemes.mjs';
import {mouthCues} from '../engine/audio/word-timings.mjs';
import {wavFromPcm} from '../engine/providers/files.mjs';
import {lipSync} from '../engine/render/lip-sync.mjs';
import {phoneViseme} from '../engine/rig-mouth.mjs';

const temp = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-align-test-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
};
/** Tone and silence, as [seconds, loud] stretches. */
const wav = (stretches, rate = 24_000) => {
  const parts = stretches.map(([seconds, loud]) => {
    const pcm = Buffer.alloc(Math.round(seconds * rate) * 2);
    if (loud) for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round(12000 * Math.sin((2 * Math.PI * 200 * i) / rate)), i * 2);
    return pcm;
  });
  return wavFromPcm(Buffer.concat(parts), rate);
};
const SOUND = [[0.2, false], [0.6, true], [0.4, false], [0.6, true], [0.2, false]];

test('Devanagari and Gujarati spelling give syllables with the closing consonants', () => {
  assert.deepEqual(indicVisemes('कमल'), ['ih', 'aa', 'mm', 'aa', 'ih']);
  assert.deepEqual(indicVisemes('पानी'), ['pp', 'aa', 'ih', 'ee']);
  assert.deepEqual(indicVisemes('કેમ'), ['ih', 'ee', 'mm']);
  assert.deepEqual(indicVisemes('વહ'), ['ff', 'aa']);
  assert.equal(indicVisemes('hello'), null);
  const {cues} = mouthCues([{text: 'પાણી', start: 0, end: 1}]);
  assert.deepEqual(cues.map((c) => c.viseme), ['pp', 'aa', 'ih', 'ee']);
  assert.deepEqual(cues.map((c) => c.shape), ['closed', 'open', 'wide', 'wide']);
});

test('Hindi phones as eSpeak and MFA write them map to shapes', () => {
  const expected = {'bʱ': 'pp', 'pʰ': 'pp', 'mː': 'mm', 't̪': 'th', 'd̪ʱ': 'th', 'ʈʰ': 'ih', 'tʃʰ': 'ch', 'ʤ': 'ch', 'ʋ': 'ff', 'ɦ': 'ih', 'ɑː': 'aa', 'ə̃': 'aa', 'iː': 'ee'};
  for (const [phone, viseme] of Object.entries(expected)) assert.equal(phoneViseme(phone), viseme, phone);
});

test('speech is found by loudness and words are laid over it, never across a pause', () => {
  const sound = decodeWav(wav(SOUND));
  assert.equal(sound.rate, 24_000);
  const spans = speechSpans(sound);
  assert.deepEqual(spans.map((s) => s.map((t) => Math.round(t * 10) / 10)), [[0.2, 0.8], [1.2, 1.8]]);
  const words = estimateWords('કેમ છો', spans);
  assert.deepEqual(words.map((w) => [w.text, w.approximate]), [['કેમ', true], ['છો', true]]);
  assert.ok(words[0].end <= 0.81 && words[1].start >= 1.19, JSON.stringify(words));
  assert.deepEqual(estimateWords('x', []), []);
});

test('the aligner comes first, then the recogniser, then the estimate; a failing tool is reported', async (t) => {
  const dir = temp(t), file = path.join(dir, 'take.wav');
  writeFileSync(file, wav(SOUND));
  const phones = [{text: 'm', start: 0.2, end: 0.4}];
  const aligner = {available: () => true, languages: ['hi'], align: async () => ({words: [{text: 'माँ', start: 0.2, end: 0.8}], phones})};
  const asked = [];
  const transcriber = {available: () => true, transcribe: async (f, o) => (asked.push([decodeWav((await import('node:fs')).readFileSync(f)).rate, o.language]), {words: [{text: 'one', start: 0.2, end: 0.8}, {text: 'two', start: 1.2, end: 1.8}]})};
  assert.equal((await alignSpeech(file, 'माँ', {language: 'hi', aligner, transcriber})).method, 'aligner');
  const heard = await alignSpeech(file, 'one two', {language: 'en', aligner, transcriber});
  assert.deepEqual([heard.method, asked], ['recogniser', [[16_000, 'en']]]);
  const wrong = await alignSpeech(file, 'something else entirely', {language: 'en', transcriber, cacheDir: path.join(dir, 'cache')});
  assert.equal(wrong.method, 'estimate');
  assert.match(wrong.warnings[0], /do not match/);
  writeFileSync(path.join(dir, 'other.wav'), 'not a wav');
  assert.equal(await alignSpeech(path.join(dir, 'other.wav'), 'x'), null);
});

test('a render gives drawn speakers mouth cues from their takes and leaves authored ones alone', async (t) => {
  const dir = temp(t);
  mkdirSync(path.join(dir, 'tts'), {recursive: true});
  writeFileSync(path.join(dir, 'tts/a.wav'), wav(SOUND));
  const scene = (id, extra = {}) => ({id, duration: 3, layers: [{id: 'c', type: 'character', character: 'pip'}],
    narration: [{id: `${id}-l`, text: 'પાણી છે', language: 'gu', speakerId: 'pip', assetId: 'a', seconds: 2}], ...extra});
  const authored = [{start: 0, end: 1, viseme: 'mm', speakerId: 'pip'}];
  const doc = {brief: {language: 'gu'}, assets: [], timeline: {fps: 30, scenes: [scene('s'), scene('k', {mouthCues: authored}), {...scene('e'), layers: []}]}};
  const made = await lipSync({doc, files: {a: 'tts/a.wav'}, stageDir: dir, speech: {}});
  const [first, kept, nobody] = made.doc.timeline.scenes;
  assert.ok(first.mouthCues.length >= 4 && first.mouthCues.every((c) => c.approximate && c.speakerId === 'pip'));
  assert.deepEqual([kept.mouthCues, nobody.mouthCues], [authored, undefined]);
  assert.match(made.warnings[0].message, /estimated from the loudness/);
  assert.equal(doc.timeline.scenes[0].mouthCues, undefined, 'the saved document is not changed');
  const timed = await lipSync({doc, files: {}, stageDir: dir, timings: {'s-l': {phones: [{text: 'p', start: 0.2, end: 0.4}]}}, speech: {}});
  assert.deepEqual(timed.doc.timeline.scenes[0].mouthCues.map((c) => [c.viseme, c.approximate]), [['pp', false]]);
  assert.deepEqual((await lipSync({doc: {...doc, brief: {narration: {lipSync: false}}}, files: {}, stageDir: dir})).warnings, []);
});
