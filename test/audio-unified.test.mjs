// One mixing core: the plans and graphs for episodes and for timeline projects, held against the rules the
// composition used to apply, and the handling of long commands. Nothing runs ffmpeg.
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {COMMAND_LIMIT, commandLength, runMix, runMixSync} from '../engine/audio/ffmpeg-command.mjs';
import {ffmpegMixArgs, MAX_INPUT_CHARS, MAX_INPUTS} from '../engine/audio/ffmpeg-mix.mjs';
import {planMix, trackGain} from '../engine/audio/plan.mjs';
import {planRenderAudio} from '../engine/audio/render-plan.mjs';
import {planSoundtrack} from '../engine/audio/soundtrack-plan.mjs';
import {musicVolume} from '../src/studio/profile.ts';
import {soundtrack} from '../src/studio/soundtrack.ts';
import {clipAudio, duckGain, itemEnd, itemGain, musicGain, narrationTimes, speechIntervals} from '../src/timeline/audio.ts';
import {totalFrames} from '../src/timeline/plan.ts';
import {renderEpisode} from '../scripts/lib/render.mjs';
import {curves, evaluate} from './helpers/ffmpeg-expression.mjs';

const near = (a, b, what) => assert.ok(Math.abs(a - b) < 2e-3, `${what}: ${a} is not ${b}`);

test('an episode plan and its graph give the composition\'s level on every frame', () => {
  const video = {audio: {music: {enabled: true, track: 'calm', volume: 0.4, duckedVolume: 0.1, fadeInSeconds: 1, fadeOutSeconds: 2}, effects: {enabled: true, volume: 0.5}}};
  const street = {file: 'assets/street.wav', at: [0, 0.2], volume: 1, changes: [{at: 'headphones', volume: 0.25}]};
  const lines = (at) => [{at, frames: 30, file: 'voice.wav', cues: [{text: 'Put on', start: 0, end: 0.4}, {text: 'headphones', start: 0.4, end: 1}]}];
  // The first two lines are 8 frames apart, so their dips overlap.
  const timed = [
    {id: 'a', template: 'closing', from: 0, length: 68, props: {environmentSounds: [street]}, lines: [...lines(10), ...lines(48)]},
    {id: 'b', template: 'hook', from: 68, length: 200, props: {turn: 0.2}, lines: lines(100)},
  ];
  const props = {episode: 'e', take: 't', video}, frames = 268, fps = 30;
  const plan = planSoundtrack(props, timed, frames, {fps, audio: {}});
  const {sounds, speaking} = soundtrack({...props, timed}, {}, fps);
  const built = ffmpegMixArgs(plan, Object.fromEntries(plan.tracks.map((x) => [x.assetId, x.assetId])), 'out.wav');
  const graph = curves(built.filter);
  assert.equal(graph.length, sounds.length);
  for (const [i, sound] of sounds.entries()) {
    const track = plan.tracks[i];
    assert.equal(track.assetId, sound.src);
    assert.equal(track.start, sound.from / fps);
    assert.equal(track.loop, !!sound.music);
    for (let f = Math.ceil(sound.from); f < frames; f++) {
      const local = f - Math.ceil(sound.from);
      const expected = sound.music ? musicVolume(f, speaking, frames, fps, sound.music) : typeof sound.volume === 'function' ? sound.volume(local) : sound.volume;
      near(trackGain(plan, track, f / fps + 1e-7), expected, `${sound.key} plan at ${f}`);
      near(evaluate(graph[i], f / fps - track.start), expected, `${sound.key} graph at ${f}`);
    }
  }
});

// A project with every rule in play and neither tracks nor processing: what the composition used to mix.
const project = () => ({
  brief: {narration: {mode: 'tts'}},
  transcripts: {t: {segments: [{start: 0.5, end: 1}, {start: 1.5, end: 2}]}},
  assets: [{id: 'c', kind: 'video', duration: 30, hasAudio: true}, {id: 't', kind: 'video', duration: 30, hasAudio: true}, ...['v', 'm', 'x'].map((id) => ({id, kind: 'audio', duration: 2}))],
  timeline: {fps: 30, scenes: [
    {id: 'a', duration: 4, layers: [{id: 'one', type: 'video', assetId: 'c', volume: 0.8}], narration: [
      {id: 'n1', text: 'x', assetId: 'v', at: 0.5, seconds: 1}, {id: 'n2', text: 'x', assetId: 'v', at: 2.1, seconds: 1}]},
    {id: 'b', duration: 4, transitionIn: {type: 'crossfade', seconds: 1}, layers: [{id: 'two', type: 'video', assetId: 't', fadeIn: 0.5, at: 1}], narration: []},
  ]},
  audio: {music: [{id: 'bed', assetId: 'm', loop: true, gainDb: -6, fadeIn: 1, fadeOut: 2}], sfx: [{id: 'hit', assetId: 'x', start: 3, fadeOut: 0.5}], mix: {duckDb: -15}},
});

test('a project without tracks is planned with the composition\'s own levels', () => {
  const doc = project(), fps = 30;
  const plan = planMix(doc);
  assert.equal(plan.rules, 'composition');
  assert.deepEqual([plan.attack, plan.release], [0.3, 0.5]);
  const total = totalFrames(doc) / fps;
  const speech = speechIntervals(doc);
  const narrated = narrationTimes(doc).map((x) => [x.start, x.end]);
  const built = ffmpegMixArgs(plan, {c: 'c.mp4', t: 't.mp4', v: 'v.wav', m: 'm.wav', x: 'x.wav'}, 'out.wav');
  const graph = curves(built.filter);
  const clips = clipAudio(doc);
  const expected = (track, t) => {
    if (track.kind === 'narration') return 1;
    if (track.kind === 'music') return musicGain(t, doc.audio.music[0], itemEnd(doc.audio.music[0], 2, total), speech, -15);
    if (track.kind === 'sfx') return itemGain(t, doc.audio.sfx[0], itemEnd(doc.audio.sfx[0], 2, total));
    const clip = clips.find((x) => x.layer.id === track.id);
    const ducks = !doc.transcripts[clip.layer.assetId];
    return clip.gain(t * fps - clip.from) * (ducks ? duckGain(t, narrated, -15) : 1);
  };
  assert.equal(plan.tracks.length, 6);
  for (const [i, track] of plan.tracks.entries()) {
    for (let f = Math.ceil(track.start * fps); f < Math.floor(track.end * fps); f++) {
      const t = f / fps + 1e-7;
      near(trackGain(plan, track, t), expected(track, t), `${track.id} plan at ${f}`);
      near(evaluate(graph[i], t - track.start), expected(track, t), `${track.id} graph at ${f}`);
    }
  }
});

test('adding a track or clean-up keeps the rules those projects were already mixed with', () => {
  const tracked = project();
  tracked.audio.tracks = [{id: 'rain', kind: 'ambience', assetId: 'x'}];
  assert.deepEqual([planMix(tracked).rules, planMix(tracked).attack, planMix(tracked).release], ['tracks', 0.33, 0.47]);
  const cleaned = project();
  cleaned.audio.mix.processing = {narration: {highpassHz: 80}};
  assert.equal(planMix(cleaned).rules, 'tracks');
});

const many = (count, dir) => {
  const tracks = Array.from({length: count}, (_, i) => ({kind: 'sfx', id: `s${i}`, assetId: `a${i}`, start: i % 50, end: 60, gainDb: -3, fadeIn: 0, fadeOut: 0, loop: false, duck: false}));
  const plan = {duration: 60, processing: {}, targetLufs: -16, truePeakDb: -1, duckDb: -12, attack: 0.3, release: 0.5, speech: [], narration: [], tracks, warnings: []};
  const files = Object.fromEntries(tracks.map((t) => [t.assetId, path.join(dir, `${'long-name-'.repeat(8)}${t.assetId}.wav`)]));
  return {plan, files};
};
const folder = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-long-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
};

test('a very large project is mixed in batches with every command short enough for Windows', async (t) => {
  const dir = folder(t);
  const {plan, files} = many(1000, dir);
  const built = ffmpegMixArgs(plan, files, path.join(dir, 'mix.wav'), {normalize: true});
  assert.ok(built.steps.length > 1);
  let opened = 0;
  for (const step of built.steps) {
    const inputs = step.args.filter((a, i) => step.args[i - 1] === '-i');
    opened += inputs.length;
    assert.ok(inputs.length <= MAX_INPUTS && inputs.join('').length < MAX_INPUT_CHARS);
    assert.ok(step.args.includes('pcm_s24le'));
  }
  assert.equal(opened, 1000);
  const final = built.args[built.args.indexOf('-filter_complex') + 1];
  assert.match(final, new RegExp(`amix=inputs=${built.steps.length}:duration=longest,volume=${built.steps.length},loudnorm`));
  const counts = [...final.matchAll(/volume=(\d+)\[a\d+\]/g)].map((m) => Number(m[1]));
  assert.equal(counts.reduce((a, b) => a + b, 0), 1000, 'each batch is multiplied back');

  const ran = [], scripts = [];
  await runMix(built, async (args) => {
    ran.push(args);
    assert.ok(commandLength(args) < 30_000, `${commandLength(args)}`);
    const at = args.indexOf('-/filter_complex');
    if (at >= 0) { scripts.push(args[at + 1]); assert.match(readFileSync(args[at + 1], 'utf8'), /\[out\]$/); }
    writeFileSync(args.at(-1), 'sound');
  });
  assert.equal(ran.length, built.steps.length + 1);
  assert.ok(scripts.length >= built.steps.length);
  assert.ok(scripts.every((f) => !existsSync(f)) && built.steps.every((s) => !existsSync(s.output)), 'temporary files are removed');
  assert.ok(existsSync(path.join(dir, 'mix.wav')));
});

test('a long graph goes in a file, an older ffmpeg is given the older option, and failures clean up', async (t) => {
  const dir = folder(t);
  const args = ['-v', 'error', '-filter_complex', 'x'.repeat(COMMAND_LIMIT), path.join(dir, 'out.wav')];
  const seen = [];
  await runMix({args}, async (given) => {
    seen.push(given[2]);
    if (given[2] === '-/filter_complex') throw new Error("Unrecognized option '/filter_complex'.");
  });
  assert.deepEqual(seen, ['-/filter_complex', '-filter_complex_script']);
  seen.length = 0;
  runMixSync({args}, (given) => {
    seen.push(given[2]);
    if (seen.length === 1) throw Object.assign(new Error('Command failed'), {stderr: Buffer.from("Unrecognized option '/filter_complex'.")});
  });
  assert.equal(seen.length, 2);
  let file;
  await assert.rejects(runMix({args}, async (given) => { file = given[3]; throw new Error('disk full'); }), /disk full/);
  assert.equal(existsSync(file), false);
  const short = ['-filter_complex', 'anull', path.join(dir, 'out.wav')];
  await runMix({args: short}, async (given) => assert.deepEqual(given, short));
});

test('the render plan carries the batches of its mix and stems', (t) => {
  const dir = folder(t);
  const doc = project();
  doc.audio.sfx = Array.from({length: 150}, (_, i) => ({id: `h${i}`, assetId: 'x', start: i % 8}));
  const planned = planRenderAudio(doc, {files: {c: 'c.mp4', t: 't.mp4', v: 'v.wav', m: 'm.wav', x: 'x.wav'}, hashes: {c: '1', t: '2', v: '3', m: '4', x: '5'}, outputDir: dir, stems: true});
  assert.ok(planned.mix.steps.length > 1);
  assert.ok(planned.stems.find((s) => s.name === 'sfx').steps.length > 1);
  assert.deepEqual(planned.stems.find((s) => s.name === 'music').steps, []);
});

test('an episode render draws the picture muted and then adds the one mixer\'s sound', (t) => {
  const dir = folder(t);
  const saved = process.env.DRISHYAFORGE_WORKSPACE, log = console.log;
  process.env.DRISHYAFORGE_WORKSPACE = dir;
  console.log = () => {};
  t.after(() => {
    console.log = log;
    if (saved === undefined) delete process.env.DRISHYAFORGE_WORKSPACE; else process.env.DRISHYAFORGE_WORKSPACE = saved;
  });
  const calls = [];
  renderEpisode('episodes/t', {}, {
    loadEpisode: () => ({dir, spec: {episode: 't', take: 'v1'}}),
    prepare: () => ({resolved: {}, formats: ['landscape'], voiceUsed: 'none', timeline: () => ({frames: 30}), specFile: 'spec.json', projectFile: 'project.json'}),
    remotion: (args) => { calls.push(args); mkdirSync(path.dirname(args[3]), {recursive: true}); writeFileSync(args[3], 'video'); },
    node: (args) => { calls.push(args); if (args[0].endsWith('srt.mjs')) writeFileSync(args[2], 'x'); },
    metadata: () => ({}),
  });
  assert.ok(calls[0].includes('--muted'));
  assert.deepEqual(calls[1], ['scripts/soundtrack.mjs', 'spec.json', calls[0][3]]);
});
