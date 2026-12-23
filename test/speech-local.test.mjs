// Fake programs that write their documented JSON, and click tracks held in memory. Nothing listens to audio.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {test} from 'node:test';
import {detectBeats} from '../engine/audio/beats.mjs';
import {mfaAligner, whisperCpp} from '../engine/audio/recognisers.mjs';
import {parseTranscript} from '../engine/media/transcript.mjs';

test('whisper.cpp words keep their confidence', async () => {
  let args;
  const run = async (bin, a) => {
    args = a;
    writeFileSync(`${a[a.indexOf('-of') + 1]}.json`, JSON.stringify({transcription: [
      {text: ' नमस्ते', offsets: {from: 0, to: 600}, tokens: [{text: '[_BEG_]', p: 0.1}, {text: ' x', p: 0.9}, {text: 'y', p: 0.7}]},
      {text: ' [MUSIC]', offsets: {from: 600, to: 900}},
    ]}));
  };
  const tool = whisperCpp({bin: '/opt/whisper-cli', model: '/m/ggml-small.bin', run});
  const {words} = await tool.transcribe('talk.wav', {language: 'hi-IN'});
  assert.deepEqual(words, [{text: 'नमस्ते', start: 0, end: 0.6, confidence: 0.8}]);
  assert.equal(args[args.indexOf('-l') + 1], 'hi');
  assert.equal(parseTranscript(JSON.stringify({words}), 'json')[0].words[0].confidence, 0.8);
  await assert.rejects(tool.transcribe('talk.mp3'), {code: 'UNSUPPORTED'});
  await assert.rejects(whisperCpp({bin: 'b', model: 'ggml-base.en.bin', run}).transcribe('a.wav', {language: 'gu'}), {code: 'UNSUPPORTED'});
});

test('forced alignment keeps the script wording and marks what it missed', async () => {
  const run = async (bin, args) => {
    assert.equal(args[0], 'align_one');
    writeFileSync(args[5], JSON.stringify({tiers: {words: {entries: [[0, 0.2, ''], [0.2, 0.5, 'hello'], [0.5, 0.6, '<unk>'], [0.9, 1.2, 'world']]}}}));
  };
  const tool = mfaAligner({bin: '/opt/mfa', models: {en: {dictionary: 'd', acoustic: 'a'}}, run});
  const made = await tool.align('line.wav', 'Hello big world', {seconds: 1.3});
  assert.deepEqual(made.words.map((w) => [w.text, w.approximate, w.confidence]), [['Hello', false, null], ['big', true, null], ['world', false, null]]);
  await assert.rejects(tool.align('line.wav', 'કેમ', {language: 'gu'}), {code: 'UNSUPPORTED'});
});

const clicks = (bpm, seconds, offset, rate = 16000) => {
  const samples = new Float32Array(rate * seconds);
  for (let t = offset; t < seconds; t += 60 / bpm) {
    const from = Math.round(t * rate);
    for (let i = 0; i < 400 && from + i < samples.length; i++) samples[from + i] = (i % 2 ? -0.8 : 0.8) * (1 - i / 400);
  }
  return {rate, samples};
};

test('beats are found at the right tempo and place, the same every time', () => {
  for (const bpm of [90, 128]) {
    const found = detectBeats(clicks(bpm, 20, 0.25));
    assert.ok(Math.abs(found.bpm - bpm) < 1, `${found.bpm} for ${bpm}`);
    for (const beat of found.beats) {
      const off = (beat - 0.25) % (60 / bpm);
      assert.ok(Math.min(off, 60 / bpm - off) < 0.04, `${beat} at ${bpm}`);
    }
    assert.deepEqual(detectBeats(clicks(bpm, 20, 0.25)), found);
  }
  assert.deepEqual(detectBeats({rate: 16000, samples: new Float32Array(32000)}), {bpm: null, beats: [], onsets: [], confidence: 0});
});
