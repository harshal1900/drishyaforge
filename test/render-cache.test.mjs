// Frame sizes, cache keys and locks of the timeline renderer. Heavy steps are replaced; no media is made.
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {emptyDocument} from '../engine/schema.mjs';
import {canvasSize} from '../engine/output.mjs';
import {prepareBundle} from '../engine/render/bundle.mjs';
import {clearWorkDirs, engineHash, ENGINE_SOURCES} from '../engine/render/cache.mjs';
import {acquire} from '../engine/render/lock.mjs';
import {defaultConcurrency, stopwatch} from '../engine/render/resources.mjs';
import {root} from '../scripts/lib/workspace.mjs';
import {render} from '../engine/render/index.mjs';
import {sliceScene} from '../src/timeline/plan.ts';

const temp = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-cache-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
};
const document = (sizes) => ({
  ...emptyDocument(), timeline: {fps: 25, scenes: [{id: 'a', duration: 1, layers: []}, {id: 'b', duration: 1, layers: []}]},
  ...(sizes ? {brief: {...emptyDocument().brief, export: {sizes}}} : {}),
});
const fakes = (seen = []) => ({
  engineHash: () => 'engine', creditsFor: () => 'credits\n',
  ffmpeg: async (args) => { if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'joined'); return {stderr: ''}; },
  createRenderer: async () => ({
    picture: async ({output, props}) => { seen.push(props); writeFileSync(output, 'segment'); },
    audio: async ({output}) => writeFileSync(output, 'sound'), still: async ({output}) => writeFileSync(output, 'still'), close: async () => {},
  }),
});

test('a scene slice keeps the custom frame sizes', () => {
  const sizes = {landscape: {width: 1440, height: 720}};
  assert.deepEqual(sliceScene(document(sizes), 'b').doc.brief.export, {sizes});
  assert.equal(sliceScene(document(), 'b').doc.brief.export, undefined);
});

test('segments and the manifest have the exact custom dimensions, and only that shape is redrawn when they change', async (t) => {
  const dir = temp(t), seen = [];
  const options = {projectDir: dir, formats: ['landscape', 'vertical'], quality: 'final', outDir: path.join(dir, 'out')};
  const run = (sizes) => render({...options, doc: document(sizes)}, fakes(seen));
  const manifest = () => JSON.parse(readFileSync(path.join(dir, 'out/manifest.json'), 'utf8'));

  await run({landscape: {width: 1440, height: 720}, vertical: {width: 720, height: 1440}});
  // What timelineMetadata reads from the segment input.
  assert.deepEqual(seen.map((p) => [p.format, p.doc.brief.export.sizes[p.format], p.doc.timeline.fps]), [
    ...Array(2).fill(['landscape', {width: 1440, height: 720}, 25]), ...Array(2).fill(['vertical', {width: 720, height: 1440}, 25]),
  ]);
  assert.deepEqual(manifest().output.landscape, {width: 1440, height: 720, fps: 25, resolution: '1080p'});
  assert.deepEqual(manifest().output.vertical, {width: 720, height: 1440, fps: 25, resolution: '1080p'});

  seen.length = 0;
  await run({landscape: {width: 1280, height: 720}, vertical: {width: 720, height: 1440}});
  assert.deepEqual(seen.map((p) => p.format), ['landscape', 'landscape']);
  assert.equal(manifest().output.landscape.height, 720);

  seen.length = 0;
  await run(undefined);
  assert.equal(seen.length, 4);
  assert.deepEqual(manifest().output.vertical, {...canvasSize('vertical'), fps: 25, resolution: '1080p'});
});

// A process id far above what the system hands out, standing for a process that has gone.
const GONE = 2 ** 22 + 12345;

test('everything the composition imports is part of the renderer hash', () => {
  const seen = new Set(), queue = ['src/index.ts'];
  // Root also registers the episode templates, which never draw a timeline.
  const notTimeline = /^src\/(Episode|templates\/|studio\/(?!dialogue)|story\/|registry)/;
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, spec] of readFileSync(path.join(root, file), 'utf8').matchAll(/from '(\.[^']+)'|import '(\.[^']+)'/g)) {
      if (!spec) continue;
      const base = path.posix.join(path.posix.dirname(file), spec);
      const found = ['', '.ts', '.tsx'].map((e) => base + e).find((f) => /\.\w+$/.test(f) && existsSync(path.join(root, f)));
      if (found && !notTimeline.test(found)) queue.push(found);
    }
  }
  const missing = [...seen].filter((f) => !ENGINE_SOURCES.some((s) => f === s || f.startsWith(`${s}/`)));
  assert.deepEqual(missing, []);
  assert.notEqual(engineHash(root, ENGINE_SOURCES, 'linux-x64'), engineHash(root, ENGINE_SOURCES, 'darwin-arm64'));
});

test('a slice keeps the pause between lines', () => {
  const doc = document();
  doc.timeline.scenes[0].narration = [{id: 'n', text: 'hi', pauseAfter: 0.5, volume: 0.5}];
  assert.deepEqual(sliceScene(doc, 'a').doc.timeline.scenes[0].narration, [{id: 'n', text: 'hi', at: undefined, seconds: undefined, pauseAfter: 0.5}]);
});

test('a lock admits one at a time, outlives a dead holder and stops waiting when cancelled', async (t) => {
  const dir = temp(t);
  writeFileSync(path.join(dir, `tts.${GONE}-00000000.lock`), '');
  let inside = 0, most = 0;
  await Promise.all(Array.from({length: 4}, async () => {
    const release = await acquire(dir, 'tts', {delayMs: 3});
    most = Math.max(most, ++inside);
    await new Promise((resolve) => setTimeout(resolve, 5));
    inside--;
    release();
  }));
  assert.equal(most, 1);
  assert.deepEqual(readdirSync(dir), []);
  const release = await acquire(dir, 'tts');
  await assert.rejects(acquire(dir, 'tts', {delayMs: 3, signal: AbortSignal.timeout(20)}), {name: 'TimeoutError'});
  release();
});

test('only the working folders of gone processes are cleared', (t) => {
  const dir = temp(t);
  for (const name of [`render-${GONE}-a`, `render-${process.pid}-b`, 'segments']) mkdirSync(path.join(dir, name));
  clearWorkDirs(dir);
  assert.deepEqual(readdirSync(dir).sort(), [`render-${process.pid}-b`, 'segments']);
});

test('a fully kept render starts no renderer and writes the same files', async (t) => {
  const dir = temp(t);
  const options = {projectDir: dir, doc: document(), formats: ['landscape'], outDir: path.join(dir, 'one')};
  const first = await render(options, fakes());
  const second = await render({...options, outDir: path.join(dir, 'two')}, {...fakes(), createRenderer: async () => assert.fail('started')});
  const files = (list) => list.filter((a) => a.name !== 'manifest.json').map((a) => [a.name, a.sha256]);
  assert.deepEqual(files(second), files(first));
  const {metrics} = JSON.parse(readFileSync(path.join(dir, 'two/manifest.json'), 'utf8'));
  assert.deepEqual([metrics.rendererStarted, metrics.segments, metrics.segmentsReused], [false, 2, 2]);
  assert.ok(metrics.concurrency >= 1 && metrics.stagesMs.sound >= 0);
});

test('the bundle is built once and each job adds only its own files to its own copy', async (t) => {
  const dir = temp(t), cacheRoot = path.join(dir, 'bundles');
  let builds = 0;
  const build = async ({publicDir, outDir}) => {
    builds++;
    assert.deepEqual(readdirSync(publicDir), []);
    mkdirSync(path.join(outDir, 'public'), {recursive: true});
    writeFileSync(path.join(outDir, 'index.html'), 'page');
  };
  const job = async (name, key = 'k') => {
    const publicDir = path.join(dir, name, 'public'), dest = path.join(dir, name, 'bundle');
    mkdirSync(publicDir, {recursive: true});
    writeFileSync(path.join(publicDir, name), name);
    await prepareBundle({cacheRoot, key, publicDir, dest, build});
    return readdirSync(path.join(dest, 'public'));
  };
  mkdirSync(path.join(cacheRoot, `old.${GONE}-ab.partial`), {recursive: true});
  assert.deepEqual(await job('one'), ['one']);
  assert.deepEqual(await job('two'), ['two']);
  assert.equal(builds, 1);
  assert.deepEqual(readdirSync(cacheRoot), ['k']);
  assert.deepEqual(readdirSync(path.join(cacheRoot, 'k/public')), []);
  await job('three', 'changed');
  assert.equal(builds, 2);
  await assert.rejects(prepareBundle({cacheRoot, key: 'broken', publicDir: dir, dest: path.join(dir, 'x'), build: async () => { throw new Error('no'); }}), /no/);
  assert.deepEqual(readdirSync(cacheRoot).sort(), ['changed', 'k']);
});

test('concurrency follows processors and memory, and time is added up by stage', () => {
  const GB = 2 ** 30;
  assert.equal(defaultConcurrency({cpus: 10, memory: 32 * GB}), 5);
  assert.equal(defaultConcurrency({cpus: 10, memory: 8 * GB}), 4);
  assert.equal(defaultConcurrency({cpus: 2, memory: 2 * GB}), 1);
  let t = 0;
  const watch = stopwatch(() => t);
  t = 5; watch.lap('render'); t = 8; watch.lap('join'); t = 9; watch.lap('render'); t = 12;
  assert.deepEqual(watch.read(), {totalMs: 12, stagesMs: {preflight: 5, render: 6, join: 1}});
});
