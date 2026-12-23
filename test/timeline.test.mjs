// Geometry, motion, gain curves and the renderer's control flow. Heavy steps are replaced; no media is made.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {emptyDocument} from '../engine/schema.mjs';
import {parseLoudness} from '../engine/render/audio.mjs';
import {mediaByScene, segmentKey} from '../engine/render/cache.mjs';
import {QUALITY, render} from '../engine/render/index.mjs';
import {ttsRequest} from '../engine/render/narration.mjs';
import {dbToGain, duckGain, itemEnd, musicGain, speechIntervals} from '../src/timeline/audio.ts';
import {captionBand, contentArea, fitInto, layerBox, mediaGeometry, reframe, safeArea, wrapCues} from '../src/timeline/layout.ts';
import {layerAnim, particles, transitionStyle, words, zoomAt} from '../src/timeline/motion.ts';
import {sceneFrames, sliceScene, totalFrames} from '../src/timeline/plan.ts';

const near = (a, b, label, slack = 1e-6) => assert.ok(Math.abs(a - b) <= slack, `${label}: ${a} is not ${b}`);
const size = {landscape: {width: 1920, height: 1080}, portrait: {width: 1080, height: 1350}, vertical: {width: 1080, height: 1920}, square: {width: 1080, height: 1080}};
const scene = (id, duration, extra = {}) => ({id, duration, layers: [], narration: [], ...extra});
const doc = (scenes, extra = {}) => ({...emptyDocument(), timeline: {fps: 30, scenes}, ...extra});

test('key graphics stay inside the safe edges and never reach the caption strip', () => {
  for (const [format, frame] of Object.entries(size)) {
    const band = captionBand(format, frame), safe = safeArea(format);
    for (const type of ['title', 'kinetic', 'text', 'callout', 'lowerThird', 'cta', 'endCard', 'diagram', 'character', 'logo']) {
      for (const box of [undefined, {x: 0, y: 0.8, w: 1, h: 0.2}]) {
        const b = layerBox({id: 'l', type, box}, format, frame, true);
        assert.ok(b.y + b.h <= band.y, `${format} ${type} overlaps captions`);
        assert.ok(b.x >= safe.x - 1e-9 && b.x + b.w <= safe.x + safe.w + 1e-9, `${format} ${type} leaves the safe edges`);
      }
    }
    assert.ok(contentArea(format, frame, false).h > contentArea(format, frame, true).h);
  }
});

test('a full-bleed picture fills the frame but a contained one counts as a key graphic', () => {
  assert.deepEqual(layerBox({id: 'v', type: 'video'}, 'vertical', size.vertical, true), {x: 0, y: 0, w: 1, h: 1});
  const b = layerBox({id: 'v', type: 'video', fit: 'contain'}, 'vertical', size.vertical, true);
  assert.ok(b.h < 0.8);
  assert.deepEqual(fitInto({x: 0.9, y: 0.9, w: 0.2, h: 0.2}, {x: 0, y: 0, w: 1, h: 1}), {x: 0.8, y: 0.8, w: 0.2, h: 0.2});
});

test('side-by-side columns become rows in tall frames unless the format says otherwise', () => {
  const layer = {id: 'v', type: 'video', box: {x: 0.5, y: 0, w: 0.5, h: 1}, crop: {x: 0, y: 0, w: 0.5, h: 1}};
  assert.deepEqual(reframe(layer, 'landscape').box, layer.box);
  assert.deepEqual(reframe(layer, 'vertical').box, {x: 0, y: 0.5, w: 1, h: 0.5});
  const own = reframe({...layer, formats: {vertical: {box: {x: 0, y: 0, w: 1, h: 0.3}, focus: {x: 0.2, y: 0.5}}}}, 'vertical');
  assert.deepEqual(own.box, {x: 0, y: 0, w: 1, h: 0.3});
  assert.deepEqual(own.focus, {x: 0.2, y: 0.5});
});

test('cover framing keeps the focus in view without showing past the source', () => {
  const source = {width: 1600, height: 900}, rect = {x: 0, y: 0, w: 900, h: 900};
  near(mediaGeometry(source, rect).shown.x, -350, 'centred');
  near(mediaGeometry(source, rect, {focus: {x: 0, y: 0.5}}).shown.x, 0, 'left edge');
  near(mediaGeometry(source, rect, {focus: {x: 1, y: 0.5}}).shown.x, -700, 'right edge');
  const contained = mediaGeometry(source, rect, {fit: 'contain'});
  near(contained.shown.w, 900, 'contained width');
  assert.ok(contained.shown.h < 900);
});

test('long captions are split and share the time', () => {
  const parts = wrapCues([{start: 0, end: 10, text: 'one two three four five six seven eight nine ten eleven twelve'}], 12);
  assert.ok(parts.length > 1);
  assert.equal(parts[0].start, 0);
  near(parts.at(-1).end, 10, 'ends with the cue');
  for (let i = 1; i < parts.length; i++) near(parts[i].start, parts[i - 1].end, 'no gap');
});

test('animation, transitions, zoom, highlights and particles are pure functions of time', () => {
  assert.equal(layerAnim({enter: {type: 'fade'}}, 0, 3).opacity, 0);
  assert.equal(layerAnim({enter: {type: 'fade'}}, 1, 3).opacity, 1);
  near(layerAnim({exit: {type: 'fade'}}, 3, 3).opacity, 0, 'gone at the end');
  assert.equal(transitionStyle({type: 'cut'}, 0).opacity, 1);
  assert.equal(transitionStyle({type: 'wipe', seconds: 1}, 0).clip, 0);
  assert.equal(transitionStyle({type: 'fade', seconds: 1}, 2).opacity, 1);
  assert.equal(zoomAt([{t: 0, scale: 1}, {t: 2, scale: 2}], 1).scale, 1.5);
  assert.equal(zoomAt([{t: 0, scale: 0.2}], 0).scale, 1);
  assert.deepEqual(words('Make it Really fast!', ['really fast']).filter((w) => w.highlighted).map((w) => w.word), ['Really', 'fast!']);
  assert.deepEqual(particles('p', 5, 1), particles('p', 5, 1));
  assert.notDeepEqual(particles('p', 5, 1), particles('q', 5, 1));
});

test('scene frames add up and a slice changes only with its own scene', () => {
  const document = doc([scene('a', 1.01), scene('b', 1.01, {narration: [{id: 'n', text: 'hello', seconds: 1}]})]);
  assert.equal(sceneFrames(document).reduce((n, s) => n + s.frames, 0), totalFrames(document));
  const slice = sliceScene(document, 'b');
  assert.equal(slice.doc.timeline.scenes.length, 1);
  assert.equal(slice.cues[0].text, 'hello');
  assert.ok(slice.cues[0].start < 0.05);
  const edited = structuredClone(document);
  edited.audio.mix.duckDb = -20;
  edited.timeline.scenes[0].title = 'changed';
  const key = (d) => segmentKey({props: sliceScene(d, 'b'), scale: 1, crf: 18, engine: 'e'});
  assert.equal(key(edited), key(document));
  edited.timeline.scenes[1].narration[0].text = 'bye';
  assert.notEqual(key(edited), key(document));
  assert.notEqual(segmentKey({props: slice, scale: 1, crf: 18, engine: 'f'}), segmentKey({props: slice, scale: 1, crf: 18, engine: 'e'}));
});

test('music ducks on the edited timeline, across loop boundaries', () => {
  const clip = {id: 'clip', kind: 'video', file: 'sources/c.mp4', hasAudio: true, duration: 30};
  const document = doc([scene('a', 10, {layers: [{id: 'v', type: 'video', assetId: 'clip', in: 4, speed: 2}]})], {
    assets: [clip], transcripts: {clip: {segments: [{start: 8, end: 12, text: 'spoken'}]}},
  });
  assert.deepEqual(speechIntervals(document), [[2, 4]]);
  const speech = [[2, 4], [20, 22]];
  near(duckGain(3, speech, -12), dbToGain(-12), 'under speech');
  near(duckGain(10, speech, -12), 1, 'between');
  const item = {id: 'm', assetId: 'song', loop: true, gainDb: -6};
  assert.equal(itemEnd(item, 8, 30), 30);
  assert.equal(itemEnd({...item, loop: false}, 8, 30), 8);
  // The song is 8 s long; speech in its third pass still ducks it.
  near(musicGain(21, item, 30, speech, -12), dbToGain(-18), 'third loop');
});

test('a muted or frozen clip is not treated as speech', () => {
  const clip = {id: 'clip', kind: 'video', file: 'sources/c.mp4', hasAudio: true};
  for (const extra of [{muted: true}, {volume: 0}, {freezeAt: 1}]) {
    const document = doc([scene('a', 5, {layers: [{id: 'v', type: 'video', assetId: 'clip', ...extra}]})], {assets: [clip]});
    document.brief.narration.mode = 'original';
    assert.deepEqual(speechIntervals(document), []);
  }
});

test('tts lines become a narrator spec with one speaker per voice and speed', () => {
  const document = doc([scene('a', 8, {narration: [{id: 'one', text: 'Hi.'}, {id: 'two', text: 'Sh.', voice: 'af_heart', delivery: 'whisper'}, {id: 'rec', text: 'mine', assetId: 'x'}]})]);
  const request = ttsRequest(document);
  assert.deepEqual(request.spec.scenes[0].dialogue.map((l) => l.say), ['Hi.', 'Sh.']);
  assert.equal(Object.keys(request.spec.cast).length, 2);
  assert.equal(request.warnings[0].code, 'DELIVERY_UNSUPPORTED');
});

test('silence has no loudness to normalise', () => {
  assert.equal(parseLoudness('noise {"input_i":"-inf","input_tp":"-inf","input_lra":"0","input_thresh":"-70","target_offset":"inf"}'), null);
  assert.equal(parseLoudness('x {"input_i":"-20","input_tp":"-3","input_lra":"4","input_thresh":"-30","target_offset":"0.2"}').i, -20);
});

test('episode chunks depend only on the media each scene shows', () => {
  const scenes = [{id: 'a', props: {file: 'episodes/e/assets/a.png'}}, {id: 'b', props: {file: 'episodes/e/assets/b.png'}}];
  const [a, b] = mediaByScene(scenes, ['episodes/e/assets/a.png', 'episodes/e/assets/b.png', 'episodes/e/captures/list.json', 'episodes/e/assets/s.wav']);
  assert.deepEqual(a, ['episodes/e/assets/a.png', 'episodes/e/captures/list.json']);
  assert.deepEqual(b, ['episodes/e/assets/b.png', 'episodes/e/captures/list.json']);
});

// A project on disk with a text file standing in for a picture, and fakes that only write placeholder text.
const project = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-render-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  mkdirSync(path.join(dir, 'sources'));
  writeFileSync(path.join(dir, 'sources/p.png'), 'placeholder');
  const asset = {id: 'p', kind: 'image', file: 'sources/p.png', sha256: createHash('sha256').update('placeholder').digest('hex')};
  const document = doc([scene('a', 1, {layers: [{id: 'i', type: 'image', assetId: 'p'}]}), scene('b', 1, {narration: [{id: 'n', text: 'words'}]})], {assets: [asset]});
  const calls = {picture: 0, closed: 0};
  const deps = {
    engineHash: () => 'engine',
    creditsFor: () => 'credits\n',
    ffmpeg: async (args) => { if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'joined'); return {stderr: ''}; },
    createRenderer: async () => ({
      picture: async ({output}) => { calls.picture++; writeFileSync(output, 'segment'); },
      audio: async ({output}) => writeFileSync(output, 'sound'),
      still: async ({output}) => writeFileSync(output, 'still'),
      close: async () => { calls.closed++; },
    }),
  };
  return {dir, document, deps, calls, options: {projectDir: dir, doc: document, formats: ['landscape'], outDir: path.join(dir, 'out')}};
};

test('render returns hashed artifacts for the asked formats only and reuses unchanged scenes', async (t) => {
  const {document, deps, calls, options, dir} = project(t);
  const artifacts = await render(options, deps);
  const names = artifacts.map((a) => a.name);
  for (const name of ['video-landscape.mp4', 'poster-landscape.png', 'captions.srt', 'captions.vtt', 'transcript.txt', 'credits.txt', 'manifest.json']) assert.ok(names.includes(name), name);
  assert.ok(!names.some((n) => n.includes('portrait')));
  assert.ok(artifacts.every((a) => /^[0-9a-f]{64}$/.test(a.sha256) && a.bytes > 0));
  assert.equal(calls.picture, 2);
  await render(options, deps);
  assert.equal(calls.picture, 2, 'nothing changed');
  document.timeline.scenes[1].narration[0].text = 'other words';
  await render(options, deps);
  assert.equal(calls.picture, 3, 'only the edited scene');
  assert.equal(calls.closed, 2, 'no renderer was started when everything was kept');
  assert.equal(readFileSync(path.join(dir, 'sources/p.png'), 'utf8'), 'placeholder');
});

test('render refuses changed, missing and outside files before starting a browser', async (t) => {
  const {document, deps, options, dir} = project(t);
  const never = {...deps, createRenderer: async () => assert.fail('started')};
  writeFileSync(path.join(dir, 'sources/p.png'), 'other');
  await assert.rejects(render(options, never), {code: 'ASSET_CHANGED'});
  rmSync(path.join(dir, 'sources/p.png'));
  await assert.rejects(render(options, never), {code: 'ASSET_MISSING'});
  const outside = path.join(tmpdir(), `df-outside-${process.pid}.png`);
  writeFileSync(outside, 'placeholder');
  t.after(() => rmSync(outside, {force: true}));
  symlinkSync(outside, path.join(dir, 'sources/p.png'));
  await assert.rejects(render(options, never), {code: 'PATH_OUTSIDE_PROJECT'});
  await assert.rejects(render({...options, formats: ['wide']}, never), {code: 'BAD_REQUEST'});
  assert.ok(document);
});

test('cancelling stops the render, closes the browser and keeps no half segment', async (t) => {
  const {deps, calls, options, dir} = project(t);
  const controller = new AbortController();
  const create = deps.createRenderer;
  deps.createRenderer = async (input) => ({...(await create(input)), picture: () => new Promise(() => controller.abort())});
  await assert.rejects(render({...options, signal: controller.signal}, deps), {code: 'CANCELLED'});
  assert.equal(calls.closed, 1);
  assert.ok(!existsSync(path.join(dir, 'out/video-landscape.mp4')));
});

test('preview keeps even sides in every shape', () => {
  for (const {width, height} of Object.values(size)) for (const side of [width, height]) assert.equal(Math.round(side * QUALITY.preview.scale) % 2, 0);
});

test('stems and chapters are written when asked for, one stem per kind of sound present', async (t) => {
  const {document, deps, options} = project(t);
  document.brief.export = {stems: true};
  document.brief.narration = {mode: 'none'};
  const names = (await render(options, deps)).map((a) => a.name);
  assert.ok(names.includes('chapters.json'));
  assert.ok(!names.some((n) => n.startsWith('stem-')), 'no recorded sound, so no stem');
  document.assets.push({id: 'm', kind: 'audio', file: 'sources/p.png', sha256: document.assets[0].sha256, duration: 2});
  document.audio.music = [{id: 'mu', assetId: 'm'}];
  assert.deepEqual((await render(options, deps)).map((a) => a.name).filter((n) => n.startsWith('stem-')), ['stem-music.wav']);
});
