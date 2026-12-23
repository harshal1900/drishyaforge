// The job records of the timeline renderer. Heavy steps are replaced; no media is made.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {chapterManifest} from '../engine/chapters.mjs';
import {cancelJob, createJob, listJobs, readJob, resumeJob, updateJob} from '../engine/jobs.mjs';
import {pin, pruneCache} from '../engine/render/cache.mjs';
import {chapterMarks, ffmetadata} from '../engine/render/chapter-marks.mjs';
import {render} from '../engine/render/index.mjs';
import {evenCanvas, outputSettings} from '../engine/output.mjs';
import {emptyDocument} from '../engine/schema.mjs';
import {runJob} from '../engine/worker.mjs';

const temp = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-rjobs-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
};
const queue = (dir, extra = {}) => {
  mkdirSync(path.join(dir, 'revisions'), {recursive: true});
  writeFileSync(path.join(dir, 'revisions/000001.json'), JSON.stringify({doc: emptyDocument()}));
  return createJob(dir, {projectId: 'p', revision: 1, hash: 'h', formats: ['landscape'], ...extra});
};

test('custom sizes give even output at any scale', () => {
  for (const [width, scale] of [[1282, 0.6], [1442, 2 / 3], [1080, 4 / 3], [1922, 1]]) {
    assert.equal(Math.round(evenCanvas({width, height: 720}, scale).width * scale) % 2, 0);
  }
  const doc = {...emptyDocument(), brief: {...emptyDocument().brief, export: {sizes: {landscape: {width: 1282, height: 722}}}}};
  const {width, height} = outputSettings(doc, 'landscape', 'preview');
  assert.deepEqual([width % 2, height % 2], [0, 0]);
});

test('processes changing one job at once lose no change', async (t) => {
  const dir = temp(t), id = queue(dir);
  updateJob(dir, id, {count: 0});
  const source = `import {updateJob} from ${JSON.stringify(pathToFileURL(path.resolve('engine/jobs.mjs')).href)};
    for (let i = 0; i < 25; i++) updateJob(process.argv[1], process.argv[2], (job) => ({count: job.count + 1}));`;
  await Promise.all(Array.from({length: 4}, () => new Promise((resolve, reject) => {
    spawn(process.execPath, ['--input-type=module', '-e', source, dir, id], {stdio: 'inherit'}).on('close', (code) => (code ? reject(new Error(`exit ${code}`)) : resolve()));
  })));
  assert.equal(readJob(dir, id).count, 100);
  assert.equal(listJobs(dir).length, 1);
});

test('a cancelled job stays cancelled and its render is stopped', async (t) => {
  const dir = temp(t), id = queue(dir);
  const kill = t.mock.method(process, 'kill');
  let stopped;
  const job = await runJob(dir, id, {env: {}, render: async ({onProgress, signal}) => {
    cancelJob(dir, id);
    onProgress({step: 'render', fraction: 0.5});
    stopped = signal.aborted;
    return [];
  }});
  assert.equal(job.state, 'cancelled');
  assert.equal(stopped, true);
  assert.equal(kill.mock.calls.filter((c) => c.arguments[1] === 'SIGTERM').length, 0, 'the running process is never signalled');
  assert.equal(updateJob(dir, id, {state: 'running'}).state, 'cancelled');
});

const fakes = (over = {}) => ({
  engineHash: () => 'engine', creditsFor: () => 'credits\n',
  ffmpeg: async (args) => { if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'joined'); return {stderr: ''}; },
  createRenderer: async () => ({
    picture: async ({output}) => writeFileSync(output, 'segment'),
    audio: async ({output}) => writeFileSync(output, 'sound'), still: async ({output}) => writeFileSync(output, 'still'), close: async () => {},
  }),
  ...over,
});
const scenes = (count, duration = 1) => ({...emptyDocument(), timeline: {fps: 25, scenes: Array.from({length: count}, (_, i) => ({id: `s${i}`, duration, layers: [{id: `l${i}`, type: 'title', text: `Part=${i}`}]}))}});
const drawing = (picture) => fakes({createRenderer: async () => ({...await fakes().createRenderer(), picture})});

test('a resumed job draws only what the stopped one had not', async (t) => {
  const dir = temp(t), id = queue(dir);
  writeFileSync(path.join(dir, 'revisions/000001.json'), JSON.stringify({doc: scenes(3)}));
  let drawn = 0;
  const failing = drawing(async ({output}) => {
    if (drawn === 2) throw new Error('out of memory');
    drawn++;
    writeFileSync(output, 'segment');
  });
  const first = await runJob(dir, id, {env: {}, render: (o) => render(o, failing)});
  assert.deepEqual([first.state, first.checkpoint.done, first.checkpoint.total], ['failed', 2, 3]);

  const next = resumeJob(dir, id);
  let redrawn = 0;
  const second = await runJob(dir, next, {env: {}, render: (o) => render(o, drawing(async ({output}) => { redrawn++; writeFileSync(output, 'segment'); }))});
  assert.deepEqual([second.state, second.resumedFrom, redrawn], ['done', id, 1]);
  assert.throws(() => resumeJob(dir, next), /nothing to resume/);
  assert.throws(() => resumeJob(dir, queue(dir)), /still queued/);
  const lost = queue(dir);
  updateJob(dir, lost, {state: 'running', pid: 2 ** 22 + 12345});
  resumeJob(dir, lost);
  assert.equal(readJob(dir, lost).problems[0].code, 'WORKER_LOST');
});

test('cache quota removes the oldest remakeable files, never pinned, recent, voice or export files', (t) => {
  const dir = temp(t), cache = path.join(dir, 'cache'), now = Date.now();
  const put = (name, ageHours) => {
    const file = path.join(dir, name);
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(file, '1234567890');
    utimesSync(file, new Date(now - ageHours * 3600_000), new Date(now - ageHours * 3600_000));
    return file;
  };
  const old = put('cache/segments/landscape/old.mp4', 30), held = put('cache/segments/landscape/held.mp4', 40), mid = put('cache/sound/mid.wav', 20);
  const fresh = put('cache/stills/fresh.png', 0), voice = put('cache/tts/voice.wav', 900), out = put('exports/j/video.mp4', 900), source = put('sources/a.mp4', 900);
  symlinkSync(path.join(dir, 'sources'), path.join(cache, 'segments/linked'));
  const work = path.join(cache, `render-${process.pid}-x`);
  mkdirSync(work);
  pin(cache, work, [held]);
  assert.equal(pruneCache(cache, {maxBytes: 25, now}).removed, 2);
  assert.deepEqual([old, mid, held, fresh, voice, out, source].map((f) => existsSync(f)), [false, false, true, true, true, true, true]);
  pruneCache(cache, {maxBytes: 0, maxAgeMs: 1, now});
  assert.deepEqual([held, fresh, source].map((f) => existsSync(f)), [true, true, true]);
});

test('a long video carries chapter marks, and is still made if they cannot be written', async (t) => {
  assert.deepEqual(chapterMarks(chapterManifest(scenes(20))), []);
  const marks = chapterMarks(chapterManifest(scenes(25, 5)));
  assert.equal(marks.length, 12);
  assert.equal(marks.at(-1).end, 125);
  assert.match(ffmetadata(marks), /title=Part\\=0\n/);
  const dir = temp(t), joins = [];
  await render({projectDir: dir, doc: scenes(25, 5), formats: ['landscape'], outDir: path.join(dir, 'out')}, fakes({ffmpeg: async (args) => {
    if (args.includes('concat')) joins.push(args.includes('-map_chapters'));
    if (args.includes('-map_chapters')) throw new Error('no such demuxer');
    if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'joined');
    return {stderr: ''};
  }}));
  assert.deepEqual(joins, [true, false]);
  const manifest = JSON.parse(readFileSync(path.join(dir, 'out/manifest.json'), 'utf8'));
  assert.equal(manifest.chapterMarks, 0);
  assert.match(manifest.warnings.join(), /chapter marks/);
});
