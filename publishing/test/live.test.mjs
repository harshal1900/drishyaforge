// The live adapters against a fake YouTube and Gmail. No request here leaves the computer.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createManualAdapter} from '../src/adapters/manual.mjs';
import {createApp} from '../src/app.mjs';
import {liveGate} from '../src/live/gate.mjs';
import {createGmailNotifier, mime} from '../src/live/gmail.mjs';
import {authRequest, exchangeCode, tokenSource} from '../src/live/oauth.mjs';
import {createYouTubeAdapter} from '../src/live/youtube.mjs';
import {HOUR, apps, setup} from './helpers.mjs';

const ON = {DRISHYAFORGE_PUBLISH_MODE: 'live'};
const reply = (status, body = {}, headers = {}) => ({status, headers, body: JSON.stringify(body)});
const apiError = (status, reason) => reply(status, {error: {code: status, errors: [{reason}], message: 'SECRET-DETAIL'}});

/** A small pretend YouTube. `override(request)` may return a reply or throw to simulate trouble. */
const fakeYouTube = () => {
  const api = {log: [], videos: {}, comments: [], stored: 0, total: 0, override: null};
  api.transport = async (req) => {
    api.log.push(req);
    const forced = api.override?.(req);
    if (forced) return forced;
    const url = new URL(req.url);
    if (req.method === 'POST' && url.searchParams.get('uploadType') === 'resumable') {
      api.meta = JSON.parse(req.body);
      api.stored = 0;
      return reply(200, {}, {location: 'https://youtube.googleapis.com/upload/youtube/v3/videos?upload_id=SESSION-SECRET'});
    }
    if (url.searchParams.has('upload_id')) {
      const [, range, total] = /^bytes (\*|\d+-\d+)\/(\d+)$/.exec(req.headers['content-range']);
      api.total = Number(total);
      if (range !== '*') api.stored = Number(range.split('-')[1]) + 1;
      if (api.stored === api.total) {
        api.videos.vid00001 ??= {status: api.meta.status};
        return reply(201, {id: 'vid00001'});
      }
      return reply(308, {}, api.stored ? {range: `bytes=0-${api.stored - 1}`} : {});
    }
    if (url.pathname.endsWith('/videos') && req.method === 'PUT') { const b = JSON.parse(req.body); api.videos[b.id].status = b.status; return reply(200, b); }
    if (url.pathname.endsWith('/videos')) return reply(200, {items: [{status: api.videos[url.searchParams.get('id')].status}]});
    if (url.pathname.endsWith('/commentThreads')) { api.comments.push(JSON.parse(req.body)); return reply(200, {id: 'c1'}); }
    return reply(200);
  };
  return api;
};

const live = async (options = {}) => {
  const t = await setup(options);
  const api = fakeYouTube();
  writeFileSync(path.join(t.home, 'live.json'), JSON.stringify({youtube: true}));
  const adapter = createYouTubeAdapter({transport: api.transport, gate: liveGate({env: ON, home: t.home, service: 'youtube'}), accessToken: async () => 'fake-access-token', chunkSize: 8});
  Object.assign(t.adapters.youtube, adapter);
  return {...t, api};
};
const chunks = (api) => api.log.filter((r) => /^bytes \d/.test(r.headers['content-range'] ?? ''));
const posts = (api, part) => api.log.filter((r) => r.method === 'POST' && r.url.includes(part)).length;

test('live adapters are off unless both switches are on, at every request', async () => {
  const t = await setup();
  const off = () => createYouTubeAdapter({transport: async () => reply(200), gate: liveGate({env: {}, home: t.home, service: 'youtube'}), accessToken: async () => 'x'});
  assert.throws(off, /is off/);
  assert.throws(() => createYouTubeAdapter({transport: async () => reply(200), gate: liveGate({env: ON, home: t.home, service: 'youtube'}), accessToken: async () => 'x'}), /live\.json/);
  assert.throws(() => createYouTubeAdapter({gate: () => {}}), /transport/);
  const l = await live();
  writeFileSync(path.join(l.home, 'live.json'), '{}');
  await l.approve();
  await l.app.publisher.runDue();
  assert.equal(l.api.log.length, 0);
});

test('the application itself does not load the live adapters and has no network transport', () => {
  const src = fileURLToPath(new URL('../src', import.meta.url));
  for (const file of readdirSync(src, {recursive: true}).filter((f) => f.endsWith('.mjs') && !String(f).startsWith('live'))) {
    assert.doesNotMatch(readFileSync(path.join(src, file), 'utf8'), /from '\.\/live\/|import\(.*live/, String(file));
  }
});

test('a full live run sends the documented requests and no secret is logged', async () => {
  const t = await live();
  await t.approve();
  await t.app.publisher.runDue();
  assert.equal(t.job().state, 'manual_pending');
  assert.equal(t.job().data.videoId, 'vid00001');
  assert.equal(t.job().data.uploadUrl, null);
  assert.deepEqual([t.api.meta.status.privacyStatus, t.api.meta.status.selfDeclaredMadeForKids, t.api.meta.snippet.title], ['private', false, 'A title']);
  const sent = Buffer.concat(chunks(t.api).map((r) => r.body));
  assert.equal(sent.toString(), 'content of demo-episode-landscape.mp4');
  assert.ok(chunks(t.api).every((r, i, all) => i === all.length - 1 || r.body.length === 8));
  assert.ok(t.api.log.some((r) => r.url.includes('/thumbnails/set?videoId=vid00001')));
  assert.ok(t.api.log.some((r) => r.headers['content-type']?.startsWith('multipart/related')));
  assert.equal(t.api.comments[0].snippet.topLevelComment.snippet.textOriginal, 'Hello');
  assert.doesNotMatch(JSON.stringify(t.app.store.all('SELECT * FROM audit')), /fake-access-token|SESSION-SECRET/);
});

test('a dropped connection during upload resumes from what YouTube holds', async () => {
  const t = await live();
  await t.approve();
  let count = 0;
  t.api.override = (req) => { if (/^bytes \d/.test(req.headers['content-range'] ?? '') && ++count === 3) throw new Error('reset'); };
  await t.app.publisher.runDue();
  assert.equal(t.job().state, 'retry');
  await t.later(HOUR);
  assert.equal(posts(t.api, 'uploadType=resumable'), 1);
  assert.equal(chunks(t.api).at(3).headers['content-range'], `bytes 16-23/${t.api.total}`);
  assert.equal(t.job().data.videoId, 'vid00001');
});

test('a lost final reply is recovered by asking, without a second video', async () => {
  const t = await live();
  await t.approve();
  let lost = false;
  const real = t.api.transport;
  Object.assign(t.adapters.youtube, createYouTubeAdapter({gate: () => {}, accessToken: async () => 't', chunkSize: 1000, transport: async (req) => {
    const res = await real(req);
    if (res.status === 201 && !lost) { lost = true; throw new Error('reset'); }
    return res;
  }}));
  await t.app.publisher.runDue();
  assert.equal(t.job().state, 'retry');
  await t.later(HOUR);
  assert.equal(posts(t.api, 'uploadType=resumable'), 1);
  assert.equal(t.job().data.videoId, 'vid00001');
});

test('an expired session after the whole file was sent waits for a person', async () => {
  const t = await live();
  await t.approve();
  t.api.override = (req) => {
    const range = req.headers['content-range'] ?? '';
    if (range.startsWith('bytes */')) return reply(404);
    const [, end, total] = /-(\d+)\/(\d+)/.exec(range) ?? [];
    if (total && Number(end) === total - 1) return reply(503);
  };
  await t.app.publisher.runDue();
  await t.later(HOUR);
  assert.equal(t.job().state, 'outcome_unknown');
  assert.equal(posts(t.api, 'uploadType=resumable'), 1);
});

test('pausing stops an upload between chunks', async () => {
  const t = await live();
  await t.approve();
  t.api.override = (req) => { if (/^bytes 8-/.test(req.headers['content-range'] ?? '')) t.app.service.setPaused(true, 'owner'); };
  await t.app.publisher.runDue();
  assert.equal(chunks(t.api).length, 2);
  assert.equal(t.job().state, 'queued');
  t.api.override = null;
  t.app.service.setPaused(false, 'owner');
  await t.app.publisher.runDue();
  assert.equal(t.job().data.videoId, 'vid00001');
});

for (const [name, response, state] of [
  ['a server error on a comment', () => reply(500), 'outcome_unknown'],
  ['no answer to a comment', () => { throw new Error('timeout'); }, 'outcome_unknown'],
  ['an expired sign-in', () => apiError(401, 'authError'), 'needs_reconnect'],
  ['a used-up quota', () => apiError(403, 'quotaExceeded'), 'failed'],
  ['a rate limit', () => apiError(403, 'rateLimitExceeded'), 'retry'],
  ['a refusal', () => apiError(403, 'forbidden'), 'failed'],
]) {
  test(`${name} ends as ${state}`, async () => {
    const t = await live();
    await t.approve();
    t.api.override = (req) => (req.url.includes('commentThreads') ? response() : null);
    await t.app.publisher.runDue();
    assert.equal(t.job().state, state);
    assert.doesNotMatch(t.job().error, /SECRET-DETAIL/);
  });
}

test('a schedule is set as private with a time, and removal is confirmed', async () => {
  const t = await live({youtube: {visibility: 'public', scheduleAt: '2027-01-05T00:00:00Z'}});
  await t.approve();
  await t.app.publisher.runDue();
  assert.equal(t.api.videos.vid00001.status.publishAt, '2027-01-05T00:00:00.000Z');
  assert.equal(t.api.videos.vid00001.status.privacyStatus, 'private');
  t.api.override = (req) => (req.method === 'GET' ? reply(200, {items: [{status: {privacyStatus: 'private', publishAt: '2027-01-05T00:00:00Z'}}]}) : null);
  await t.app.publisher.cancel(t.id, 'owner');
  assert.equal(t.job().state, 'cancel_failed');
  t.api.override = null;
  await t.app.publisher.cancel(t.id, 'owner');
  assert.equal(t.job().state, 'cancelled');
  assert.equal(t.api.videos.vid00001.status.publishAt, undefined);
});

test('sign-in requests use PKCE, refresh once, and hide replies', async () => {
  const auth = authRequest({clientId: 'id', redirectUri: 'http://127.0.0.1:5000', scope: 's'});
  const params = new URL(auth.url).searchParams;
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.notEqual(params.get('code_challenge'), auth.verifier);
  assert.throws(() => authRequest({clientId: 'id', redirectUri: 'http://example.com:80', scope: 's'}));
  const log = [];
  const ok = async (req) => { log.push(new URLSearchParams(req.body)); return reply(200, {access_token: 'a', expires_in: 3600, refresh_token: 'r'}); };
  await exchangeCode(ok, {clientId: 'id', code: 'c', verifier: 'v', redirectUri: 'http://127.0.0.1:5000'});
  assert.equal(log[0].get('grant_type'), 'authorization_code');
  const source = tokenSource(ok, {clientId: 'id', refreshToken: async () => 'r'});
  await source();
  await source();
  assert.equal(log.length, 2);
  const bad = tokenSource(async () => reply(400, {error: 'invalid_grant', error_description: 'SECRET-DETAIL'}), {clientId: 'id', refreshToken: async () => 'r'});
  await assert.rejects(bad(), (e) => e.constructor.name === 'AuthError' && /invalid_grant/.test(e.message) && !/SECRET/.test(e.message));
});

test('Gmail gets a base64url message for one address, and a failure is only recorded', async () => {
  const t = await setup();
  writeFileSync(path.join(t.home, 'live.json'), JSON.stringify({gmail: true}));
  const log = [];
  const notifier = createGmailNotifier({gate: liveGate({env: ON, home: t.home, service: 'gmail'}), accessToken: async () => 'tok', to: 'owner@example.com',
    transport: async (req) => { log.push(req); return reply(200); }});
  await notifier.send({subject: 'Ready\r\nBcc: other@example.com', text: 'héllo'});
  assert.equal(log[0].url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
  const raw = JSON.parse(log[0].body).raw;
  assert.match(raw, /^[\w-]+$/);
  const message = Buffer.from(raw, 'base64url').toString();
  assert.doesNotMatch(message, /^Bcc:/m);
  assert.equal(Buffer.from(message.split('\r\n\r\n')[1], 'base64').toString(), 'héllo');
  assert.throws(() => mime({to: 'a@b.com, c@d.com', subject: 's', text: 't'}));
  const failing = createGmailNotifier({gate: () => {}, accessToken: async () => 'tok', to: 'owner@example.com', transport: async () => reply(403)});
  await assert.rejects(failing.send({subject: 's', text: 't'}), /Gmail answered 403/);
});
