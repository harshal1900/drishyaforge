import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, test} from 'node:test';
import {artifacts, jobsDir, listJobs, readJob, redact, SCHEMA_VERSION} from '../scripts/lib/jobs.mjs';
import {renderEpisode} from '../scripts/lib/render.mjs';
import {outputDir} from '../scripts/lib/studio.mjs';

let ws;
const saved = {workspace: process.env.DRISHYAFORGE_WORKSPACE, log: console.log, warn: console.warn};
let logs, warnings;
beforeEach(() => {
  ws = mkdtempSync(path.join(tmpdir(), 'df-jobs-'));
  process.env.DRISHYAFORGE_WORKSPACE = ws;
  mkdirSync(path.join(ws, 'episodes', 't', 'assets'), {recursive: true});
  writeFileSync(path.join(ws, 'episodes', 't', 'project.json'), '{}');
  writeFileSync(path.join(ws, 'episodes', 't', 'episode.json'), JSON.stringify({episode: 't', take: 'v1', scenes: []}));
  logs = []; warnings = [];
  console.log = (...a) => logs.push(a.join(' '));
  console.warn = (...a) => warnings.push(a.join(' '));
});
afterEach(() => { process.env.DRISHYAFORGE_WORKSPACE = saved.workspace; if (saved.workspace === undefined) delete process.env.DRISHYAFORGE_WORKSPACE; console.log = saved.log; console.warn = saved.warn; });

// Synthetic stand-ins for the heavy steps: they write small files where the real ones would.
const fakes = (over = {}) => ({
  prepare: () => ({resolved: {}, formats: ['landscape', 'portrait'], voiceUsed: 'none', timeline: () => ({frames: 30}), specFile: path.join(ws, 'episodes', 't', 'episode.json'), projectFile: path.join(ws, 'episodes', 't', 'project.json')}),
  remotion: (args) => { mkdirSync(path.dirname(args[3]), {recursive: true}); writeFileSync(args[3], 'video'); },
  node: (args) => { if (args[0].endsWith('srt.mjs')) writeFileSync(args[2], '1\n00:00:00,000 --> 00:00:01,000\nhi\n'); },
  metadata: () => ({title: 't'}),
  ...over,
});

test('a render records its state, inputs and artifacts, and keeps the old outputs', () => {
  const job = renderEpisode('episodes/t', {music: 'off'}, fakes());
  assert.equal(job.state, 'done');
  assert.equal(job.schemaVersion, SCHEMA_VERSION);
  assert.deepEqual(job.options, {music: 'off'});
  assert.match(job.inputs['episode.json'], /^sha256:[0-9a-f]{64}$/);
  assert.ok(!('assets/provenance.json' in job.inputs) && !('provenance.json' in job.inputs), 'missing optional inputs are left out');
  assert.deepEqual(job.artifacts.map((a) => `${a.kind}:${a.format ?? ''}`), ['video:landscape', 'subtitles:landscape', 'metadata:landscape', 'video:portrait', 'subtitles:portrait', 'metadata:portrait', 'timing:']);
  const video = job.artifacts[0];
  assert.equal(video.path, 'outputs/t/t-landscape.mp4');
  assert.equal(video.bytes, 5);
  assert.ok(existsSync(path.join(ws, video.path)));
  assert.ok(existsSync(path.join(outputDir('t'), 'timing.json')));
  assert.ok(logs.includes(`done: ${path.join(outputDir('t'), 't-landscape.mp4')}`));
  // any client reads the same record
  assert.equal(readJob(job.id).state, 'done');
  assert.equal(artifacts(job.id).length, 7);
  assert.deepEqual(listJobs({episode: 't'}).map((j) => j.id), [job.id]);
  assert.deepEqual(listJobs({episode: 'other'}), []);
  assert.equal(job.progress.step, 'check');
  assert.equal(job.progress.formatCount, 2);
});

test('a failed render is recorded, redacted and thrown again', () => {
  const secret = 'sk-test-0123456789abcdef';
  process.env.DF_TEST_API_KEY = secret;
  try {
    const boom = fakes({remotion: () => { throw new Error(`render died using ${secret}\nmore detail`); }});
    assert.throws(() => renderEpisode('episodes/t', {}, boom), /render died/);
    const [job] = listJobs();
    assert.equal(job.state, 'failed');
    assert.equal(job.problems[0].code, 'RENDER_FAILED');
    assert.equal(job.problems[0].step, 'render');
    assert.ok(!JSON.stringify(job).includes(secret), 'credential must not reach the record');
    assert.match(job.problems[0].message, /\[hidden DF_TEST_API_KEY\]/);
    assert.ok(job.endedAt);
  } finally { delete process.env.DF_TEST_API_KEY; }
});

test('a failure while preparing is recorded and artifacts so far are kept', () => {
  assert.throws(() => renderEpisode('episodes/t', {}, fakes({prepare: () => { throw new Error('no voice'); }})), /no voice/);
  assert.equal(listJobs()[0].problems[0].step, 'prepare');
  const half = fakes({node: (args) => { if (args[0].endsWith('check.mjs')) throw new Error('check failed'); writeFileSync(args[2], 'srt'); }});
  assert.throws(() => renderEpisode('episodes/t', {}, half), /check failed/);
  const job = listJobs()[0];
  assert.equal(job.state, 'failed');
  assert.deepEqual(job.artifacts.map((a) => a.kind), ['video', 'subtitles']);
});

test('a child stopped by a signal is recorded as cancelled', () => {
  const stopped = fakes({remotion: () => { throw Object.assign(new Error('killed'), {signal: 'SIGINT'}); }});
  assert.throws(() => renderEpisode('episodes/t', {}, stopped));
  assert.equal(listJobs()[0].state, 'cancelled');
});

test('a wrong folder fails as before and leaves no job', () => {
  assert.throws(() => renderEpisode('episodes/missing', {}, fakes()), /has no project\.json/);
  assert.deepEqual(listJobs(), []);
});

test('an unwritable jobs folder warns once and does not stop the render', () => {
  writeFileSync(path.join(ws, 'jobs'), 'a file where the folder should be');
  const job = renderEpisode('episodes/t', {}, fakes());
  assert.equal(job.state, 'done');
  assert.equal(warnings.length, 1);
  assert.ok(existsSync(path.join(outputDir('t'), 't-landscape.mp4')));
});

test('a job whose process vanished is reported stale; newer records are refused but do not hide others', () => {
  const good = renderEpisode('episodes/t', {}, fakes());
  const write = (id, patch) => { mkdirSync(path.join(jobsDir(), id), {recursive: true}); writeFileSync(path.join(jobsDir(), id, 'job.json'), JSON.stringify({schemaVersion: 1, id, episode: 't', startedAt: '2020-01-01T00:00:00Z', artifacts: [], ...patch})); };
  write('gone', {state: 'rendering', pid: 2 ** 30});
  write('future', {schemaVersion: 99, state: 'done'});
  assert.equal(readJob('gone').stale, true);
  assert.equal(readJob(good.id).stale, false);
  assert.throws(() => readJob('future'), /newer engine/);
  assert.deepEqual(listJobs().map((j) => j.id).sort(), ['gone', good.id].sort());
  assert.throws(() => readJob('../etc'), /Not a job id/);
  assert.throws(() => readJob('nope'), /No job/);
});

test('redact hides credential-like variables and nothing else', () => {
  const env = {MY_TOKEN: 'abcdefgh12345', PATH: '/usr/bin:/bin', SHORT_KEY: 'abc'};
  assert.equal(redact('x abcdefgh12345 /usr/bin:/bin abc', env), 'x [hidden MY_TOKEN] /usr/bin:/bin abc');
});
