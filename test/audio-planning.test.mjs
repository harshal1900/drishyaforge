import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cleanupFilter, derivedAudioArgs, loudnormFilter, parseLoudnorm, planMix, previewLine, previewPlan, proposeCuts, synthesizeExpressive, trackGain, voiceCapabilities} from '../engine/audio/index.mjs';

const word = (text, start, end) => ({text, start, end});
const segments = (words) => [{start: words[0].start, end: words.at(-1).end, text: words.map((w) => w.text).join(' '), words}];
const code = (c) => (error) => error.code === c;

test('cuts silences and fillers without touching a kept word', () => {
  const words = [word('So', 0, 0.3), word('um', 0.4, 0.7), word('here.', 0.8, 1.2), word('Next', 4, 4.4)];
  const {ranges, ops} = proposeCuts(segments(words), {sceneId: 's', layerId: 'v'});
  assert.equal(ops[0].op, 'cutSourceRanges');
  assert.ok(ranges.some((r) => r.reason === 'filler'));
  for (const w of words.filter((w) => w.text !== 'um')) {
    assert.ok(ranges.every((r) => r.to <= w.start + 0.001 || r.from >= w.end - 0.001), w.text);
  }
  const pause = ranges.find((r) => r.reason === 'silence');
  assert.ok(pause.from - 1.2 >= 0.29 && 4 - pause.to >= 0.29, 'a pause stays after the sentence');
});

test('a short word between two cuts is kept', () => {
  const words = [word('um', 1, 1.3), word('I', 1.36, 1.46), word('uh', 1.52, 1.8), word('agree', 1.9, 2.4)];
  const {ranges} = proposeCuts(segments(words), {from: 0.9});
  assert.ok(ranges.every((r) => r.to <= 1.361 || r.from >= 1.459));
  assert.ok(ranges.every((r, i) => !i || r.from - ranges[i - 1].to >= 0.2));
});

test('immediate restarts are proposed; deliberate doubles are not', () => {
  const repeat = [word('we', 0, 0.2), word('can', 0.25, 0.5), word('we', 0.6, 0.8), word('can', 0.85, 1.1), word('go', 1.2, 1.4)];
  assert.equal(proposeCuts(segments(repeat)).ranges[0].reason, 'repeat');
  assert.deepEqual(proposeCuts(segments([word('very', 0, 0.3), word('very', 0.35, 0.6)])).ranges, []);
});

test('Kokoro does not claim performances it cannot give', async () => {
  const {deliveries, cloning} = voiceCapabilities('kokoro');
  assert.equal(deliveries.conversational.supported, true);
  for (const d of ['whisper', 'sad', 'excited', 'quiet', 'emphatic', 'serious']) assert.equal(deliveries[d].supported, false);
  assert.ok(deliveries.whisper.alternatives.length);
  assert.equal(cloning.supported, false);
  assert.equal(voiceCapabilities('expressive').available, false);
  assert.throws(() => previewPlan({text: 'psst', delivery: 'whisper'}), code('UNSUPPORTED'));
  await assert.rejects(previewLine({text: 'hello'}, {installed: () => false}), code('UNAVAILABLE'));
  await assert.rejects(synthesizeExpressive({text: 'x'}), code('UNAVAILABLE'));
});

test('the plan ducks looping music on absolute time', () => {
  const doc = {
    brief: {narration: {mode: 'tts'}}, transcripts: {}, assets: [{id: 'm', kind: 'audio', duration: 4}],
    timeline: {scenes: [{id: 's', duration: 20, layers: [], narration: [{id: 'n', text: 'x', at: 10, seconds: 2}]}]},
    audio: {music: [{id: 'bed', assetId: 'm', loop: true}], sfx: [], mix: {duckDb: -12, targetLufs: -16, truePeakDb: -1}},
  };
  const plan = planMix(doc);
  const music = plan.tracks.find((t) => t.kind === 'music');
  assert.equal(music.end, 20);
  assert.equal(trackGain(plan, music, 2), 1);
  assert.ok(Math.abs(trackGain(plan, music, 11) - 10 ** (-12 / 20)) < 1e-9);
  assert.equal(trackGain(plan, music, 18), 1);
});

test('filters report what the bundled ffmpeg cannot do', () => {
  assert.match(loudnormFilter(), /^loudnorm=I=-16:TP=-1:/);
  assert.throws(() => cleanupFilter({noiseReduction: 'light'}), code('UNSUPPORTED'));
  assert.equal(cleanupFilter({noiseReduction: 'light'}, {filters: ['afftdn']}), 'afftdn=nr=6:nf=-40');
  assert.throws(() => derivedAudioArgs('a.wav', 'a.wav', 'x'), code('BAD_REQUEST'));
  assert.equal(parseLoudnorm('noise\n{"input_i": "-20.1"}\n').input_i, '-20.1');
});
