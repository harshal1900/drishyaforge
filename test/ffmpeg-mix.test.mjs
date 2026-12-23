// Argument building only: no ffmpeg runs and no files are touched.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {BUNDLED_FILTERS, detectFilters, ffmpegMixArgs, mixDocumentArgs, parseFilterList, planMix, planRenderAudio, stemNames, trackGain} from '../engine/audio/index.mjs';
import {emptyDocument, validateDocument} from '../engine/schema.mjs';

const doc = () => ({
  brief: {narration: {mode: 'tts'}}, transcripts: {},
  assets: ['m', 'v', 'a'].map((id) => ({id, kind: 'audio', duration: 4})),
  timeline: {scenes: [{id: 's', duration: 20, layers: [], narration: [{id: 'n', text: 'x', assetId: 'v', at: 10, seconds: 2}]}]},
  audio: {music: [{id: 'bed', assetId: 'm', loop: true, fadeIn: 1, fadeOut: 2}], sfx: [{id: 'off', assetId: 'a', muted: true}], mix: {},
    tracks: [
      {id: 'again', kind: 'music', assetId: 'm', start: 0},
      {id: 'spoken', kind: 'voice', assetId: 'v'},
      {id: 'rain', kind: 'ambience', assetId: 'a', start: 2, duration: 5, gainDb: -6, duckDb: -20, stem: true},
      {id: 'quiet', kind: 'sfx', assetId: 'a', start: 8, muted: true},
    ]},
});
const files = {m: 'm.wav', v: 'v.wav', a: 'a.wav'};

// Enough of ffmpeg's expression language to compare the curve with trackGain().
const evaluate = (expression, t) => new Function('t', 'clip', 'min', 'pow', 'gte', 'gt', 'iff', 'sin', 'cos', 'PI', `return ${expression.replace(/\bif\(/g, 'iff(')}`)(
  t, (x, a, b) => Math.min(b, Math.max(a, x)), Math.min, Math.pow, (a, b) => Number(a >= b), (a, b) => Number(a > b), (c, a, b) => (c ? a : b), Math.sin, Math.cos, Math.PI);

test('audio.tracks join the plan once, muted ones stay out', () => {
  const plan = planMix(doc());
  assert.deepEqual(plan.tracks.map((t) => t.id), ['n', 'bed', 'rain']);
  assert.equal(plan.warnings.filter((w) => w.includes('played once')).length, 2);
  assert.deepEqual(stemNames(plan), ['narration', 'music', 'ambience', 'rain']);
});

test('each sound has the planned gain curve on the video clock', () => {
  const plan = planMix(doc());
  const {filter, args} = ffmpegMixArgs(plan, files, 'out.wav');
  const curves = [...filter.matchAll(/volume='([^']+)':eval=frame/g)].map((m) => m[1]);
  for (const [i, track] of plan.tracks.entries()) {
    for (const at of [0.5, 2.5, 6, 9.8, 11, 12.2, 19]) {
      if (at < track.start || at >= track.end) continue;
      assert.ok(Math.abs(evaluate(curves[i], at - track.start) - trackGain(plan, track, at)) < 1e-4, `${track.id} at ${at}`);
    }
  }
  assert.match(filter, /amix=inputs=3:duration=longest,volume=3\[out\]/);
  assert.match(filter, /adelay=2000\|2000/);
  assert.equal(args.filter((a) => a === '-stream_loop').length, 1);
});

test('crop and speed are trimmed from the source', () => {
  const d = doc();
  d.audio = {music: [], sfx: [], tracks: [{id: 'fast', kind: 'sfx', assetId: 'a', start: 1, duration: 2, in: 0.5, speed: 4}]};
  d.timeline.scenes[0].narration = [];
  assert.match(mixDocumentArgs(d, files, 'out.wav').filter, /atrim=start=0\.5:duration=8,asetpts=PTS-STARTPTS,atempo=2,atempo=2,/);
});

test('speeds, crops and lengths of sounds are checked before they reach the mixer', () => {
  for (const [list, bad] of [['music', {speed: 0}], ['sfx', {fadeIn: 'x'}], ['tracks', {speed: -1}], ['tracks', {in: -2}]]) {
    const d = {...emptyDocument(), assets: [{id: 'a', kind: 'audio', file: 'sources/a.wav'}]};
    d.audio[list] = [{id: 't', kind: 'sfx', assetId: 'a', ...bad}];
    assert.ok(validateDocument(d).some((p) => p.path === `audio.${list}.0.${Object.keys(bad)[0]}`), `${list} ${JSON.stringify(bad)}`);
  }
});

test('stems keep the ducking, silence is written for none, missing filters are reported', () => {
  const plan = planMix(doc());
  const music = ffmpegMixArgs(plan, files, 'out.wav', {stem: 'music', normalize: true});
  assert.deepEqual(music.inputs, ['bed']);
  assert.match(music.filter, /pow\(10,/);
  assert.equal(music.loudness.normalized, false);
  assert.match(ffmpegMixArgs(plan, files, 'out.wav', {stem: 'sfx'}).filter, /^anullsrc/);
  assert.match(ffmpegMixArgs(plan, files, 'out.wav', {normalize: true}).filter, /loudnorm=I=-16:TP=-1/);
  const bare = ['aformat', 'aresample', 'atrim', 'asetpts', 'adelay', 'apad', 'amix', 'volume'];
  assert.equal(ffmpegMixArgs(plan, files, 'out.wav', {normalize: true, filters: bare}).loudness.reason, 'this ffmpeg has no loudnorm filter');
  assert.throws(() => ffmpegMixArgs(plan, files, 'out.wav', {filters: ['volume']}), {code: 'UNSUPPORTED'});
  assert.throws(() => ffmpegMixArgs(plan, files, 'm.wav'), {code: 'BAD_REQUEST'});
});

test('filter detection says when it had to assume', async () => {
  const listing = ' T.. = Timeline support\n ... amix              N->A       Audio mixing.\n TSC volume            A->A       Change volume.\n';
  assert.deepEqual(parseFilterList(listing), ['amix', 'volume']);
  assert.equal((await detectFilters(async () => ({stdout: listing}))).detected, true);
  const assumed = await detectFilters(async () => { throw new Error('no ffmpeg'); });
  assert.equal(assumed.detected, false);
  assert.ok(assumed.filters.includes('loudnorm') && assumed.warning);
});

const clips = (transitionIn) => ({
  brief: {narration: {mode: 'original'}}, transcripts: {}, assets: [{id: 'c', kind: 'video', duration: 30, hasAudio: true}],
  timeline: {fps: 30, scenes: [{id: 'a', duration: 4, layers: [{id: 'one', type: 'video', assetId: 'c', fadeOut: 0.5}]},
    {id: 'b', duration: 4, transitionIn, layers: [{id: 'two', type: 'video', assetId: 'c', in: 10}]}]},
  audio: {music: [], sfx: [], mix: {}},
});

test('an audio crossfade overlaps the clips at equal power, and both curves match', () => {
  const plan = planMix(clips({type: 'crossfade', seconds: 1}));
  const [one, two] = plan.tracks;
  assert.deepEqual([one.end, one.tailOut, two.start, two.riseIn], [5, 1, 4, 1]);
  const {filter} = ffmpegMixArgs(plan, {c: 'c.mp4'}, 'out.wav');
  const curves = [...filter.matchAll(/volume='([^']+)':eval=frame/g)].map((m) => m[1]);
  for (const [i, track] of plan.tracks.entries()) {
    for (const at of [1, 3.7, 4.1, 4.5, 4.9, 6]) {
      if (at < track.start || at >= track.end) continue;
      assert.ok(Math.abs(evaluate(curves[i], at - track.start) - trackGain(plan, track, at)) < 1e-4, `${track.id} at ${at}`);
    }
  }
  assert.ok(Math.abs(trackGain(plan, one, 4.5) - Math.SQRT1_2) < 1e-6);
  assert.equal(planMix(clips({type: 'crossfade', audio: false})).tracks[0].end, 4);
});

test('a clip longer than its scene is not heard over the next one', () => {
  const d = clips();
  d.timeline.scenes[0].layers[0].duration = 60;
  assert.equal(planMix(d).tracks[0].end, planMix(clips()).tracks[0].end);
});

test('clean-up runs where the filter exists and is reported where it does not', () => {
  const d = clips();
  d.audio.mix.processing = {source: {highpassHz: 80, noiseReduction: 'light', eq: [{hz: 3000, gainDb: 2}], compressor: true}};
  const bare = ffmpegMixArgs(planMix(d), {c: 'c.mp4'}, 'out.wav');
  assert.doesNotMatch(bare.filter, /afftdn|acompressor/);
  assert.equal(bare.warnings.filter((w) => w.includes('mixed without')).length, 8);
  const full = ffmpegMixArgs(planMix(d), {c: 'c.mp4'}, 'out.wav', {filters: [...BUNDLED_FILTERS, 'highpass', 'afftdn', 'equalizer', 'acompressor']});
  assert.match(full.filter, /highpass=f=80,afftdn=nr=6:nf=-40,equalizer=f=3000:t=q:w=1:g=2,acompressor=threshold=0\.125893:ratio=2\.5/);
});

test('the render plan keys each mix by what it is made from', () => {
  const d = doc();
  const options = {files, hashes: {m: 'h1', v: 'h2', a: 'h3'}, outputDir: '/tmp/x', stems: true};
  const before = planRenderAudio(d, options);
  assert.deepEqual(before.stems.map((s) => s.name), ['narration', 'music', 'ambience', 'track-rain']);
  assert.ok(before.mix.output.endsWith(`mix-${before.mix.key}.wav`));
  assert.equal(before.mix.args.at(-1), before.mix.output);
  d.audio.tracks[2].gainDb = -9;
  const after = planRenderAudio(d, options);
  assert.notEqual(after.mix.key, before.mix.key);
  assert.equal(after.stems[1].key, before.stems[1].key);
  assert.notEqual(after.stems[2].key, before.stems[2].key);
  assert.notEqual(planRenderAudio(d, {...options, hashes: {...options.hashes, m: 'h9'}}).stems[1].key, after.stems[1].key);
  assert.throws(() => planRenderAudio(d, {...options, hashes: {}}), {code: 'BAD_REQUEST'});
});
