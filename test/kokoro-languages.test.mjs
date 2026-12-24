// Hindi and the other languages of the local voice. eSpeak NG and the model are stand-ins: nothing is synthesised.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {phonemize, toKokoroSpelling} from '../engine/audio/espeak.mjs';
import {chunkText, kokoroSpeak, phoneTimes} from '../engine/audio/kokoro-speak.mjs';
import {builtInLanguages, builtInReads, builtInVoice, voiceLanguages} from '../engine/audio/language.mjs';
import {negotiateVoice} from '../engine/audio/voice.mjs';
import {addNarration} from '../engine/render/narration.mjs';

const withEspeak = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-espeak-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const bin = path.join(dir, 'espeak-ng');
  writeFileSync(bin, '');
  return {dir, env: {DRISHYAFORGE_ESPEAK_BIN: bin}};
};

test('Hindi is offered by the local voice only where eSpeak NG is installed; Gujarati never', (t) => {
  const {env} = withEspeak(t);
  assert.deepEqual(builtInLanguages({}), ['en']);
  assert.ok(builtInLanguages(env).includes('hi') && !builtInLanguages(env).includes('gu'));
  assert.equal(voiceLanguages({env}).hi.builtIn, true);
  assert.equal(voiceLanguages({env}).gu.builtIn, false);
  assert.equal(negotiateVoice({text: 'x'}, {brief: {language: 'hi-IN'}, env}).supported, true);
  assert.equal(negotiateVoice({text: 'x'}, {brief: {language: 'gu'}, env}).supported, false);
  assert.equal(builtInReads('नमस्ते API।', 'hi', env), true);
  assert.equal(builtInReads('કેમ છો', 'hi', env), false);
  assert.equal(builtInReads('नमस्ते', 'en', env), false);
  assert.equal(builtInReads('नमस्ते', 'hi', {}), false);
  assert.equal(builtInVoice('am_puck', 'hi'), 'hm_omega');
  assert.equal(builtInVoice('af_heart', 'hi'), 'hf_alpha');
  assert.equal(builtInVoice('hm_psi', 'hi'), 'hm_psi');
  assert.equal(builtInVoice('af_heart', 'en'), 'af_heart');
});

test('eSpeak NG is asked for tied IPA and its spelling becomes the voice model\'s, punctuation kept', (t) => {
  const {env} = withEspeak(t);
  const calls = [];
  const run = (bin, args, input) => (calls.push({args, input}), input.startsWith('न') ? '(en)t^ʃa^ɪ\n' : 'd^ʒi-\n');
  assert.equal(phonemize('नमस्ते। जी?', 'hi', {env, run}), 'ʧI. ʤi?');
  assert.deepEqual(calls[0].args, ['-q', '-b', '1', '--ipa', '--tie=^', '-v', 'hi', '--stdin']);
  assert.deepEqual(calls.map((c) => c.input), ['नमस्ते\n', 'जी\n']);
  assert.throws(() => phonemize('x', 'gu', {env, run}), {code: 'UNSUPPORTED'});
  assert.throws(() => phonemize('x', 'hi', {env: {}, run}), {code: 'UNAVAILABLE'});
  assert.equal(toKokoroSpelling('o^ʊ-ə^ʊ'), 'OQ');
});

test('long sentences are read in pieces and sound times come from the model\'s durations', async () => {
  const long = `${'word, '.repeat(80)}end`;
  const chunks = chunkText(long);
  assert.ok(chunks.length > 1 && chunks.every((c) => c.length <= 250));
  assert.equal(chunks.join(' ').replace(/\s+/g, ' '), long);
  // Frames of 600 samples: one before, one per sound, one after.
  assert.deepEqual(phoneTimes(['ˈ', 'm', 'I', ' '], [4, 4, 8, 8, 4, 4], 32 * 600), [
    {text: 'm', start: 0.1, end: 0.4}, {text: 'a', start: 0.4, end: 0.5}, {text: 'ɪ', start: 0.5, end: 0.6},
  ]);
  assert.equal(phoneTimes(['m'], [1, 1], 1200), null, 'the wrong number of durations');
  assert.equal(phoneTimes(['m'], [1, 1, 1], 240000), null, 'durations that do not fill the audio');

  const fake = () => {
    const tts = {
      tokenizer: (text) => ({input_ids: {dims: [1, [...text].length + 2]}, text}),
      model: async (inputs) => ({waveform: new Float32Array(inputs.n * 600), durations: {data: new BigInt64Array(inputs.n).fill(1n)}}),
    };
    tts.generate_from_ids = async (ids) => ({audio: (await tts.model({n: ids.dims.at(-1)})).waveform, sampling_rate: 24000});
    tts.generate = async (text) => tts.generate_from_ids(tts.tokenizer(text).input_ids);
    return tts;
  };
  const hindi = await kokoroSpeak(fake(), 'नमस्ते', {voice: 'hf_alpha', speed: 1, language: 'hi', phonemes: () => 'na'});
  assert.deepEqual(hindi.phones.map((p) => p.text), ['n', 'a']);
  assert.equal(hindi.result.audio.length, 4 * 600);
  const english = await kokoroSpeak(fake(), `${'aa '.repeat(120)}`, {voice: 'am_puck', speed: 1});
  assert.ok(english.phones.at(-1).end > english.phones[0].end);
  assert.ok(english.result.audio.length > 250 * 600);
});

test('a Hindi line in an English project is read by a Hindi voice of the same gender, and says so', async (t) => {
  const {dir, env} = withEspeak(t);
  let asked;
  const synthesize = async ({spec, project}) => {
    asked = {spec, project};
    writeFileSync(path.join(dir, 'a.wav'), 'x');
    return {dir, narration: {scenes: {s: [{file: 'a.wav', seconds: 1}, {file: 'a.wav', seconds: 1}]}}};
  };
  const doc = {brief: {language: 'en', narration: {mode: 'tts', voice: 'am_puck'}}, assets: [], timeline: {scenes: [{id: 's', narration: [{id: 'e', text: 'Hello.'}, {id: 'h', text: 'नमस्ते', language: 'hi'}]}]}};
  const out = await addNarration({doc, workDir: path.join(dir, 'work'), stageDir: path.join(dir, 'stage'), files: {}, synthesize, env});
  assert.deepEqual(Object.values(asked.spec.cast), [{voice: 'am_puck', speed: 1, language: 'en'}, {voice: 'hm_omega', speed: 1, language: 'hi'}]);
  assert.ok(out.warnings.some((w) => w.code === 'VOICE_MAPPED'));
  assert.equal(out.voices.find((v) => v.lineId === 'h').voice, 'hm_omega');
  await assert.rejects(addNarration({doc, workDir: path.join(dir, 'other'), stageDir: path.join(dir, 'stage2'), files: {}, synthesize, env: {}}), {code: 'TTS_UNSUPPORTED'});
});
