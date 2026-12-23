// Argument building only: no ffmpeg runs and no files are touched.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {detectFilters, ffmpegMixArgs, mixDocumentArgs, parseFilterList, planMix, stemNames, trackGain} from '../engine/audio/index.mjs';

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
const evaluate = (expression, t) => new Function('t', 'clip', 'min', 'pow', 'gte', `return ${expression}`)(
  t, (x, a, b) => Math.min(b, Math.max(a, x)), Math.min, Math.pow, (a, b) => Number(a >= b));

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
