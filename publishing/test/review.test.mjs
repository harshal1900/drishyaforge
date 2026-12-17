// One test for each gap found when reviewing the first mock build.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {PermanentError} from '../src/adapters/errors.mjs';
import {createApp} from '../src/app.mjs';
import {loadManifest, saveManifest} from '../src/manifest.mjs';
import {redact} from '../src/util.mjs';
import {HOUR, apps, setup} from './helpers.mjs';

const SCHEDULED = {youtube: {visibility: 'public', scheduleAt: '2027-01-05T00:00:00Z'}};
const hold = (t, stepName) => {
  const run = t.adapters.youtube.run;
  let release;
  const gate = new Promise((r) => { release = r; });
  t.adapters.youtube.run = async (step, ctx) => { const out = await run(step, ctx); if (step === stepName) await gate; return out; };
  return release;
};
const tick = () => new Promise((r) => setTimeout(r, 30));

test('two approvals at the same moment start the work once', async () => {
  const t = await setup();
  const second = createApp({home: t.home, now: () => t.clock.time, adapters: t.adapters});
  apps.push(second);
  const results = await Promise.allSettled([t.approve(), second.service.approve(t.id, t.version, 'owner', ['youtube'])]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
});

test('the same video submitted under another episode name is not sent twice', async () => {
  const t = await setup();
  await t.approve();
  await t.app.publisher.runDue();
  const m = loadManifest(t.folder);
  m.episode = 'demo-again';
  saveManifest(t.folder, m);
  // A folder keeps one id per submission; copy it so the old episode stays as it was.
  const {cpSync} = await import('node:fs');
  const copy = path.join(t.root, 'copy');
  cpSync(t.folder, copy, {recursive: true});
  const {id, version} = await t.app.service.submit(copy);
  await assert.rejects(t.app.service.approve(id, version, 'owner', ['youtube']), /already sent as "demo-episode"/);
});

test('cancel during a send stops after that step and removes the schedule', async () => {
  const t = await setup(SCHEDULED);
  await t.approve();
  const release = hold(t, 'release');
  const running = t.app.publisher.runDue();
  await tick();
  await t.app.publisher.cancel(t.id, 'owner');
  release();
  await running;
  assert.equal(t.job().state, 'cancelled');
  assert.equal(t.videos()[0].publishAt, null);
  assert.ok(!t.calls().includes('comment'));
});

test('a failed unschedule is reported loudly and can be tried again', async () => {
  const t = await setup(SCHEDULED);
  await t.approve();
  await t.app.publisher.runDue();
  const real = t.adapters.youtube.unschedule;
  t.adapters.youtube.unschedule = async () => { throw new PermanentError('Bearer abc.def refused'); };
  const [note] = await t.app.publisher.cancel(t.id, 'owner');
  assert.match(note, /COULD NOT REMOVE THE SCHEDULE/);
  assert.doesNotMatch(note, /abc\.def/);
  assert.equal(t.job().state, 'cancel_failed');
  assert.equal(t.app.service.approval(t.id), undefined);
  t.adapters.youtube.unschedule = real;
  await t.app.publisher.cancel(t.id, 'owner');
  assert.equal(t.videos()[0].publishAt, null);
});

test('a worker that was taken over cannot overwrite the newer state', async () => {
  const t = await setup();
  await t.approve();
  const release = hold(t, 'comment');
  const running = t.app.publisher.runDue(); // stalls inside the comment, like a sleeping computer
  await tick();
  await t.later(HOUR);
  assert.equal(t.job().state, 'outcome_unknown');
  release();
  await running;
  assert.equal(t.job().state, 'outcome_unknown');
});

test('an unexpected error from a send that cannot be resumed is never retried', async () => {
  const t = await setup();
  await t.approve();
  const run = t.adapters.youtube.run;
  t.adapters.youtube.run = async (step, ctx) => { const out = await run(step, ctx); if (step === 'comment') throw new TypeError('socket closed'); return out; };
  await t.app.publisher.runDue();
  assert.equal(t.job().state, 'outcome_unknown');
  assert.throws(() => t.app.publisher.retry(t.id, 'youtube', 'owner'), /Nothing to retry/);
});

test('confirming a lost upload needs the video id, and later steps use it', async () => {
  const t = await setup();
  await t.approve();
  const run = t.adapters.youtube.run;
  t.adapters.youtube.resumable.delete('upload');
  t.adapters.youtube.run = async (step, ctx) => { const out = await run(step, ctx); if (step === 'upload') throw new TypeError('reset'); return out; };
  await t.app.publisher.runDue();
  assert.equal(t.job().state, 'outcome_unknown');
  assert.throws(() => t.app.publisher.resolve(t.id, 'youtube', true, 'owner'), /video id/);
  t.app.publisher.resolve(t.id, 'youtube', true, 'owner', 'mock-youtube-1');
  t.adapters.youtube.run = run;
  await t.app.publisher.runDue();
  assert.equal(t.job().state, 'manual_pending');
  assert.equal(t.videos().length, 1);
});

test('a schedule that has passed is not sent, because it would publish at once', async () => {
  const t = await setup(SCHEDULED);
  await t.approve();
  t.app.service.setPaused(true, 'owner');
  await t.later(5 * 24 * HOUR - HOUR);
  t.clock.time += 2 * HOUR;
  t.app.service.setPaused(false, 'owner');
  await t.app.publisher.runDue();
  assert.ok(!t.calls().includes('release'));
  assert.equal(t.job().state, 'blocked');
});

test('approval that runs out part way stops sending, and renewing continues without repeats', async () => {
  const t = await setup();
  await t.approve();
  const run = t.adapters.youtube.run;
  t.adapters.youtube.run = async (step, ctx) => { const out = await run(step, ctx); if (step === 'upload') t.clock.time += 100 * HOUR; return out; };
  await t.app.publisher.runDue();
  assert.deepEqual(t.calls(), ['upload']);
  assert.equal(t.app.service.status(t.id), 'approval_expired');
  t.adapters.youtube.run = run;
  await t.approve();
  await t.app.publisher.runDue();
  assert.equal(t.calls().filter((c) => c === 'upload').length, 1);
  assert.equal(t.job().state, 'manual_pending');
});

test('a comment on a video scheduled a week ahead is still allowed at that time', async () => {
  const t = await setup(SCHEDULED);
  await t.approve();
  await t.app.publisher.runDue();
  await t.later(4 * 24 * HOUR + HOUR);
  assert.equal(t.videos()[0].comments.length, 1);
});

test('changing content while a schedule is live warns, and editing is refused', async () => {
  const t = await setup(SCHEDULED);
  await t.approve();
  await t.app.publisher.runDue();
  await assert.rejects(t.app.service.edit(t.id, t.version, 'owner', () => {}), /Cancel it before changing/);
  writeFileSync(path.join(t.folder, 'out', 'demo-episode-landscape.mp4'), 'new cut');
  await t.app.service.submit(t.folder);
  assert.match(t.job().error, /STILL ACTIVE/);
  await t.app.publisher.cancel(t.id, 'owner');
  assert.equal(t.videos()[0].publishAt, null);
});

test('the stored manifest and preview copy are checked against the version number', async () => {
  const t = await setup();
  await t.approve();
  t.app.store.run("UPDATE versions SET manifest = replace(manifest, 'A title', 'Another')");
  await t.app.publisher.runDue();
  assert.equal(t.calls().length, 0);
});

test('bytes handed to an adapter are checked as they are read', async () => {
  const t = await setup();
  await t.approve();
  const file = 'out/demo-episode-landscape.mp4';
  writeFileSync(t.app.service.snapshotFile(t.version, file), 'swapped');
  assert.throws(() => t.app.service.readApproved(t.id, t.version, file), /has changed/);
});

test('unsafe file names and times without a zone are refused', async () => {
  const t = await setup();
  const m = loadManifest(t.folder);
  writeFileSync(path.join(t.folder, '.env'), 'SECRET=1');
  m.assets.thumbnails = ['.env'];
  m.platforms.youtube.thumbnail = null;
  m.platforms.linkedin.thumbnail = null;
  saveManifest(t.folder, m);
  await assert.rejects(t.app.service.submit(t.folder), /not an allowed file/);
  m.assets.thumbnails = [];
  Object.assign(m.platforms.youtube, {visibility: 'public', scheduleAt: '2027-02-01T10:00'});
  saveManifest(t.folder, m);
  await assert.rejects(t.app.service.submit(t.folder), /time zone/);
});

test('secrets are removed from anything logged', async () => {
  const text = 'Authorization: Bearer ya29.abc_def refresh_token=1//0gAbCdEfGhIjKlMnOpQrSt upload_id=ADPycdv123';
  assert.doesNotMatch(redact(text), /ya29|0gAbC|ADPyc/);
  const t = await setup();
  t.app.store.audit('system', 'x', t.id, '', text);
  assert.doesNotMatch(JSON.stringify(t.app.store.all('SELECT * FROM audit')), /ya29|0gAbC|ADPyc/);
});
