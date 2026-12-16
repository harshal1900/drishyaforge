import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createMockPlatform} from '../src/adapters/mock.mjs';
import {createManualAdapter} from '../src/adapters/manual.mjs';
import {createApp} from '../src/app.mjs';
import {loadManifest, manifestPath, saveManifest, draftManifest} from '../src/manifest.mjs';
import {setPassphrase, startServer} from '../src/server.mjs';

const HOUR = 3600_000;
const PASS = 'test-passphrase-local-only';
const temps = [];
const apps = [];
after(() => { apps.forEach((a) => { try { a.close(); } catch {} }); temps.forEach((d) => rmSync(d, {recursive: true, force: true})); });

const episodeFolder = (root, {youtube = {}, linkedin = {}, ready = true} = {}) => {
  const folder = path.join(root, 'demo-episode');
  mkdirSync(path.join(folder, 'out', 'thumbnails'), {recursive: true});
  mkdirSync(path.join(folder, 'publish'), {recursive: true});
  for (const f of ['demo-episode-landscape.mp4', 'demo-episode-portrait.mp4', 'demo-episode-landscape.srt', 'demo-episode-portrait.srt']) writeFileSync(path.join(folder, 'out', f), `content of ${f}`);
  writeFileSync(path.join(folder, 'out', 'thumbnails', 'thumbnail-a-1920x1080.png'), 'png');
  writeFileSync(path.join(folder, 'publish', 'youtube.md'), '## Title\nA title\n## Description\nWords\n## Tags\na, b\n## Pinned comment\nHello');
  writeFileSync(path.join(folder, 'publish', 'linkedin.md'), '## Post\nA post\n## First comment\nSources');
  const m = draftManifest(folder);
  if (ready) m.disclosures = {madeForKids: false, syntheticMedia: false, paidPromotion: false};
  Object.assign(m.platforms.youtube, youtube);
  Object.assign(m.platforms.linkedin, linkedin);
  saveManifest(folder, m);
  return folder;
};

const setup = async (options = {}) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-test-'));
  temps.push(root);
  const clock = {time: Date.parse('2027-01-01T00:00:00Z')};
  const home = path.join(root, 'data');
  const platform = createMockPlatform(mkdirSync(home, {recursive: true}) && home, 'youtube', options.faults ?? []);
  const adapters = {youtube: platform, linkedin: createManualAdapter('linkedin')};
  const app = createApp({home, now: () => clock.time, adapters});
  apps.push(app);
  const folder = episodeFolder(root, options);
  const {id, version} = await app.service.submit(folder);
  const job = (p = 'youtube') => app.service.jobs(id).find((j) => j.platform === p);
  const approve = (platforms = ['youtube']) => app.service.approve(id, app.service.episode(id).version, 'owner', platforms);
  const later = async (ms) => { clock.time += ms; await app.publisher.runDue(); };
  return {root, home, app, adapters, folder, id, version, clock, job, approve, later, videos: () => Object.values(platform.inspect().videos), calls: () => platform.inspect().calls.map((c) => c.step)};
};

test('nothing is sent without approval, and disclosures must be answered', async () => {
  const t = await setup({ready: false});
  await t.app.publisher.runDue();
  assert.equal(t.calls().length, 0);
  await assert.rejects(t.approve(), /Answer these first: madeForKids, syntheticMedia, paidPromotion/);
  assert.equal(t.app.service.status(t.id), 'awaiting_approval');
});

test('approved work runs once, even when approved or run twice', async () => {
  const t = await setup();
  await t.approve();
  await assert.rejects(t.approve(), /not awaiting approval/);
  const second = createApp({home: t.home, now: () => t.clock.time, adapters: t.adapters});
  apps.push(second);
  await Promise.all([t.app.publisher.runDue(), second.publisher.runDue(), t.app.publisher.runDue()]);
  assert.deepEqual(t.calls(), ['upload', 'thumbnail', 'captions', 'release', 'comment']);
  assert.equal(t.videos().length, 1);
  assert.equal(t.job().state, 'manual_pending'); // pinning is done by hand
  t.app.publisher.tick(t.id, 'youtube', 'pin_comment', 'owner');
  assert.equal(t.app.service.status(t.id), 'published');
});

test('a version already published is never uploaded again, even after edits', async () => {
  const t = await setup();
  await t.approve();
  await t.app.publisher.runDue();
  await t.app.service.edit(t.id, t.version, 'owner', (m) => { m.platforms.youtube.title = 'New title'; });
  await assert.rejects(t.approve(), /already sent/);
  assert.equal(t.videos().length, 1);
});

for (const [what, change] of [
  ['the text', (f) => { const m = loadManifest(f); m.platforms.youtube.title = 'Changed'; saveManifest(f, m); }],
  ['the video', (f) => writeFileSync(path.join(f, 'out', 'demo-episode-landscape.mp4'), 'different video')],
  ['the schedule', (f) => { const m = loadManifest(f); m.platforms.youtube.visibility = 'public'; m.platforms.youtube.scheduleAt = '2027-02-01T00:00:00Z'; saveManifest(f, m); }],
]) {
  test(`changing ${what} after approval cancels the approval`, async () => {
    const t = await setup();
    await t.approve();
    change(t.folder);
    await t.app.publisher.runDue();
    assert.equal(t.calls().length, 0);
    assert.equal(t.app.service.approval(t.id), undefined);
    assert.equal(t.job().state, 'blocked');
  });
}

test('a tampered preview copy is not sent', async () => {
  const t = await setup();
  await t.approve();
  writeFileSync(t.app.service.snapshotFile(t.version, 'out/demo-episode-landscape.mp4'), 'swapped');
  await t.app.publisher.runDue();
  assert.equal(t.calls().length, 0);
});

test('approving an out-of-date page is refused', async () => {
  const t = await setup();
  writeFileSync(path.join(t.folder, 'out', 'demo-episode-portrait.mp4'), 'new cut');
  await assert.rejects(t.app.service.approve(t.id, t.version, 'owner', ['youtube']), /changed since it was submitted/);
  await assert.rejects(t.app.service.approve(t.id, t.version, 'owner', ['youtube']), /out of date/);
});

test('an unused approval expires and can be given again', async () => {
  const t = await setup();
  await t.approve();
  await t.later(73 * HOUR);
  assert.equal(t.calls().length, 0);
  assert.equal(t.app.service.status(t.id), 'approval_expired');
  await t.approve();
  await t.app.publisher.runDue();
  assert.equal(t.videos().length, 1);
});

test('pause stops sending, including part way through, and resume continues', async () => {
  const t = await setup();
  await t.approve();
  t.app.service.setPaused(true, 'owner');
  await t.app.publisher.runDue();
  assert.equal(t.calls().length, 0);
  t.app.service.setPaused(false, 'owner');
  const run = t.adapters.youtube.run;
  t.adapters.youtube.run = async (step, ctx) => { const r = await run(step, ctx); if (step === 'upload') t.app.service.setPaused(true, 'owner'); return r; };
  await t.app.publisher.runDue();
  assert.deepEqual(t.calls(), ['upload']);
  t.adapters.youtube.run = run;
  t.app.service.setPaused(false, 'owner');
  await t.app.publisher.runDue();
  assert.equal(t.videos().length, 1);
  assert.equal(t.calls().filter((c) => c === 'upload').length, 1);
});

for (const type of ['interrupted', 'lost_reply']) {
  test(`an upload that is ${type.replace('_', ' ')} is resumed without a second video`, async () => {
    const t = await setup({faults: [{step: 'upload', type}]});
    await t.approve();
    await t.app.publisher.runDue();
    assert.equal(t.job().state, 'retry');
    await t.later(HOUR);
    assert.equal(t.videos().length, 1);
    assert.equal(t.job().state, 'manual_pending');
  });
}

test('a lost reply to a comment waits for a person and is not repeated', async () => {
  const t = await setup({faults: [{step: 'comment', type: 'lost_reply'}]});
  await t.approve();
  await t.app.publisher.runDue();
  assert.equal(t.job().state, 'outcome_unknown');
  await t.later(24 * HOUR);
  assert.equal(t.videos()[0].comments.length, 1);
  t.app.publisher.resolve(t.id, 'youtube', true, 'owner');
  await t.app.publisher.runDue();
  assert.equal(t.videos()[0].comments.length, 1);
});

test('a crash in the middle of a comment is treated as unknown, not repeated', async () => {
  const t = await setup();
  await t.approve();
  const run = t.adapters.youtube.run;
  t.adapters.youtube.run = (step, ctx) => (step === 'comment' ? new Promise(() => {}) : run(step, ctx));
  t.app.publisher.runDue(); // never finishes, like a killed process
  await new Promise((r) => setTimeout(r, 50));
  await t.later(HOUR);
  assert.equal(t.job().state, 'outcome_unknown');
});

test('an expired sign-in stops that platform until retried', async () => {
  const t = await setup({faults: [{step: 'thumbnail', type: 'auth'}]});
  await t.approve(['youtube', 'linkedin']);
  await t.app.publisher.runDue();
  assert.equal(t.job().state, 'needs_reconnect');
  assert.equal(t.job('linkedin').state, 'manual_pending'); // the other platform is unaffected
  await t.later(24 * HOUR);
  assert.equal(t.job().state, 'needs_reconnect');
  t.app.publisher.retry(t.id, 'youtube', 'owner');
  await t.app.publisher.runDue();
  assert.equal(t.calls().filter((c) => c === 'upload').length, 1);
  assert.equal(t.job().state, 'manual_pending');
});

test('temporary errors stop after the retry limit; partial publishing is reported', async () => {
  const t = await setup({faults: [{step: 'upload', type: 'transient', times: 99}]});
  await t.approve(['youtube', 'linkedin']);
  for (let i = 0; i < 6; i++) await t.later(HOUR);
  assert.equal(t.job().state, 'failed');
  for (const step of ['post_video', 'add_captions', 'add_first_comment']) t.app.publisher.tick(t.id, 'linkedin', step, 'owner');
  assert.equal(t.app.service.status(t.id), 'partly_published');
});

test('a scheduled video waits to comment, and can be cancelled even while paused', async () => {
  const t = await setup({youtube: {visibility: 'public', scheduleAt: '2027-01-05T00:00:00Z'}});
  await t.approve();
  await t.app.publisher.runDue();
  assert.equal(t.job().state, 'waiting');
  assert.ok(!t.calls().includes('comment'));
  t.app.service.setPaused(true, 'owner');
  await t.app.publisher.cancel(t.id, 'owner');
  t.app.service.setPaused(false, 'owner');
  await t.later(10 * 24 * HOUR);
  assert.equal(t.videos()[0].publishAt, null);
  assert.equal(t.videos()[0].comments.length, 0);
  assert.equal(t.app.service.status(t.id), 'cancelled');
});

test('cancel removes a schedule even when the reply to scheduling was lost', async () => {
  const t = await setup({youtube: {visibility: 'public', scheduleAt: '2027-01-05T00:00:00Z'}, faults: [{step: 'release', type: 'lost_reply'}]});
  await t.approve();
  await t.app.publisher.runDue();
  assert.ok(t.videos()[0].publishAt);
  await t.app.publisher.cancel(t.id, 'owner');
  assert.equal(t.videos()[0].publishAt, null);
});

test('files outside the episode folder are refused', async () => {
  const t = await setup();
  writeFileSync(path.join(t.root, 'private.txt'), 'private');
  const m = loadManifest(t.folder);
  m.assets.thumbnails.push('../private.txt');
  saveManifest(t.folder, m);
  await assert.rejects(t.app.service.submit(t.folder), /outside the episode folder/);
  if (process.platform !== 'win32') {
    symlinkSync(path.join(t.root, 'private.txt'), path.join(t.folder, 'out', 'link.png'));
    m.assets.thumbnails = ['out/link.png'];
    m.platforms.youtube.thumbnail = null;
    m.platforms.linkedin.thumbnail = null;
    saveManifest(t.folder, m);
    await assert.rejects(t.app.service.submit(t.folder), /outside the episode folder/);
  }
});

test('invalid manifests are refused', async () => {
  const t = await setup();
  const m = loadManifest(t.folder);
  m.platforms.youtube.title = 'x'.repeat(101);
  m.platforms.youtube.scheduleAt = '2027-01-05T00:00:00Z';
  writeFileSync(manifestPath(t.folder), JSON.stringify(m));
  await assert.rejects(t.app.service.submit(t.folder), /title.*public/s);
});

test('the history detects edits', async () => {
  const t = await setup();
  assert.equal(t.app.store.verifyAudit(), true);
  t.app.store.run("UPDATE audit SET actor = 'someone else' WHERE seq = 1");
  assert.equal(t.app.store.verifyAudit(), false);
});

test('there is no live mode and no code that reaches the internet', () => {
  process.env.DRISHYAFORGE_PUBLISH_MODE = 'live';
  try { assert.throws(() => createApp({home: path.join(tmpdir(), 'unused')}), /Only mock mode exists/); }
  finally { delete process.env.DRISHYAFORGE_PUBLISH_MODE; }
  const src = fileURLToPath(new URL('../src', import.meta.url));
  for (const file of readdirSync(src, {recursive: true}).filter((f) => f.endsWith('.mjs'))) {
    const code = readFileSync(path.join(src, file), 'utf8');
    assert.doesNotMatch(code, /\bfetch\(|node:(https|net|tls|dgram|child_process)|https?\.request|WebSocket|from 'node:http'.*\brequest\b/, file);
  }
});

// The review server: what a stranger, another website, or a mail scanner can do.
const web = async () => {
  const t = await setup();
  setPassphrase(t.app.store, PASS);
  const server = await startServer({app: t.app, port: 0, tick: 0});
  const call = (url, {method = 'GET', cookie = '', origin = server.url, fields, headers = {}} = {}) => fetch(server.url + url, {
    method, redirect: 'manual', headers: {cookie, ...(method === 'POST' ? {origin, 'content-type': 'application/x-www-form-urlencoded'} : {}), ...headers}, body: fields && new URLSearchParams(fields),
  });
  const signIn = async () => {
    const res = await call('/login', {method: 'POST', fields: {passphrase: PASS}});
    const cookie = res.headers.get('set-cookie').split(';')[0];
    const csrf = /name="csrf" value="([^"]+)"/.exec(await (await call('/', {cookie})).text())[1];
    return {cookie, csrf};
  };
  return {...t, server, call, signIn};
};

test('signed-out visitors see and change nothing', async () => {
  const t = await web();
  for (const url of ['/', `/e/${t.id}`, `/asset/${t.id}/${t.version}?f=out/demo-episode-landscape.mp4`]) assert.equal((await t.call(url)).status, 303, url);
  assert.equal((await t.call(`/e/${t.id}/approve`, {method: 'POST', fields: {version: t.version, platform: 'youtube'}})).status, 401);
  assert.equal((await t.call('/login', {method: 'POST', fields: {passphrase: 'wrong-passphrase'}})).status, 401);
  for (let i = 0; i < 4; i++) await t.call('/login', {method: 'POST', fields: {passphrase: 'wrong-passphrase'}});
  assert.equal((await t.call('/login', {method: 'POST', fields: {passphrase: PASS}})).status, 429);
  assert.equal(t.app.service.status(t.id), 'awaiting_approval');
  await t.server.close();
});

test('opening links and pages approves nothing; forged and foreign requests are refused', async () => {
  const t = await web();
  const mail = readFileSync(path.join(t.home, 'outbox', readdirSync(path.join(t.home, 'outbox'))[0]), 'utf8');
  const link = /\/l\/[\w-]+/.exec(mail)[0];
  const {cookie, csrf} = await t.signIn();
  assert.equal((await t.call(link)).status, 303);
  assert.equal((await t.call(link, {cookie})).headers.get('location'), `/e/${t.id}`);
  assert.equal((await t.call(`/e/${t.id}`, {cookie})).status, 200);
  assert.equal((await t.call(`/e/${t.id}/approve?version=${t.version}&platform=youtube`, {cookie})).status, 404);
  const fields = {csrf, version: t.version, platform: 'youtube'};
  assert.equal((await t.call(`/e/${t.id}/approve`, {method: 'POST', cookie, fields, origin: 'https://evil.example'})).status, 403);
  assert.equal((await t.call(`/e/${t.id}/approve`, {method: 'POST', cookie, fields: {...fields, csrf: 'guess'}})).status, 403);
  assert.equal(t.app.service.status(t.id), 'awaiting_approval');
  assert.equal((await t.call(`/e/${t.id}/approve`, {method: 'POST', cookie, fields})).status, 303);
  assert.equal(t.app.service.status(t.id), 'approved');
  t.clock.time += 49 * HOUR;
  assert.equal((await t.call(link)).status, 410);
  assert.equal((await t.call('/', {cookie})).status, 303); // the sign-in has expired too
  assert.doesNotMatch(mail + JSON.stringify(t.app.store.all('SELECT * FROM audit')) + JSON.stringify(t.app.store.all('SELECT * FROM settings')), new RegExp(PASS));
  await t.server.close();
});

test('another host name is refused, and only listed files are served', async () => {
  const t = await web();
  const {cookie} = await t.signIn();
  const {request} = await import('node:http');
  const status = await new Promise((resolve) => request(t.server.url, {headers: {host: 'evil.example', cookie}}, (r) => resolve(r.statusCode)).end());
  assert.equal(status, 421);
  const asset = (f) => t.call(`/asset/${t.id}/${t.version}?f=${encodeURIComponent(f)}`, {cookie, headers: {range: 'bytes=0-6'}});
  assert.equal(await (await asset('out/demo-episode-landscape.mp4')).text(), 'content');
  assert.equal((await asset('../../state.db')).status, 404);
  await t.server.close();
});
