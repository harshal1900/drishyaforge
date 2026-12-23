// The job records of the timeline renderer. Heavy steps are replaced; no media is made.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {pathToFileURL} from 'node:url';
import {cancelJob, createJob, listJobs, readJob, updateJob} from '../engine/jobs.mjs';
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
  let stopped;
  const job = await runJob(dir, id, {env: {}, render: async ({onProgress, signal}) => {
    cancelJob(dir, id);
    onProgress({step: 'render', fraction: 0.5});
    stopped = signal.aborted;
    return [];
  }});
  assert.equal(job.state, 'cancelled');
  assert.equal(stopped, true);
  assert.equal(updateJob(dir, id, {state: 'running'}).state, 'cancelled');
});
