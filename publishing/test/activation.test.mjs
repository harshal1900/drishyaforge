// Sign-in, token storage, network rules and the private-only upload. Everything Google is a stand-in on this computer.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {createServer, request} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createApp} from '../src/app.mjs';
import {disconnect, signIn} from '../src/live/connect.mjs';
import {dryRun} from '../src/live/dryrun.mjs';
import {tokenSource} from '../src/live/oauth.mjs';
import {PRIVATE_SCOPE} from '../src/live/policy.mjs';
import {createLiveApp, uploadPrivate} from '../src/live/private.mjs';
import {keychainStore} from '../src/live/tokens.mjs';
import {networkTransport, oauthOnly, privateUploadOnly} from '../src/live/transport.mjs';
import {episodeFolder} from './helpers.mjs';

const temps = [];
after(() => temps.forEach((d) => rmSync(d, {recursive: true, force: true})));
const temp = () => { const d = mkdtempSync(path.join(tmpdir(), 'df-act-')); temps.push(d); return d; };
const ON = {DRISHYAFORGE_PUBLISH_MODE: 'live'};
const REFRESH = '1//fake-refresh-token-abcdefghij';
const memory = (value = null) => { const s = {value, get: async () => s.value, set: async (v) => { s.value = v; }, delete: async () => { s.value = null; }}; return s; };
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), {status, headers});
const listen = (handler) => new Promise((resolve) => { const s = createServer(handler).listen(0, '127.0.0.1', () => resolve(s)); });

// ---- sign-in ----
const browserGet = (url) => fetch(url).then((r) => r.status);
const start = (options = {}) => {
  const tokens = memory();
  const sent = [];
  let shown;
  const url = new Promise((resolve) => { shown = resolve; });
  const send = async (req) => {
    sent.push(req);
    return options.reply?.(req) ?? {status: 200, headers: {}, body: JSON.stringify({access_token: 'ya29.access', refresh_token: REFRESH, expires_in: 3600, scope: PRIVATE_SCOPE})};
  };
  const done = signIn({client: {clientId: 'client', clientSecret: 'GOCSPX-secret'}, tokens, send, scope: PRIVATE_SCOPE, show: shown, signal: options.signal, timeoutMs: options.timeoutMs ?? 5000});
  done.catch(() => {});
  return {tokens, sent, url, done};
};
const back = (authUrl, params) => {
  const u = new URL(authUrl);
  return `${u.searchParams.get('redirect_uri')}/?${new URLSearchParams({state: u.searchParams.get('state'), ...params})}`;
};

test('sign-in asks only for upload, ignores a wrong state, and stores the token once verified', async () => {
  const s = start();
  const auth = new URL(await s.url);
  assert.equal(auth.searchParams.get('scope'), PRIVATE_SCOPE);
  assert.match(auth.searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(await browserGet(back(auth.href, {state: 'forged', code: 'evil'})), 400);
  assert.equal(await browserGet(`${auth.searchParams.get('redirect_uri')}/other`), 404);
  const wrongHost = await new Promise((resolve) => request(back(auth.href, {code: 'c'}), {headers: {host: 'evil.example'}}, (r) => resolve(r.statusCode)).end());
  assert.equal(wrongHost, 404);
  assert.equal(s.sent.length, 0);
  assert.equal(await browserGet(back(auth.href, {code: 'good-code'})), 200);
  await s.done;
  const fields = new URLSearchParams(s.sent[0].body);
  assert.equal(fields.get('code'), 'good-code');
  assert.ok(fields.get('code_verifier').length >= 43);
  assert.equal(s.tokens.value, REFRESH);
  await assert.rejects(browserGet(back(auth.href, {code: 'again'})), /fetch failed/); // the listener is gone
});

test('refusal, cancellation, time-out and a missing permission store nothing', async () => {
  const denied = start();
  await browserGet(back(await denied.url, {error: 'access_denied'}));
  await assert.rejects(denied.done, /refused or cancelled/);
  const stop = new AbortController();
  const cancelled = start({signal: stop.signal});
  await cancelled.url;
  stop.abort();
  await assert.rejects(cancelled.done, /cancelled/);
  const slow = start({timeoutMs: 30});
  await assert.rejects(slow.done, /timed out/);
  const narrow = start({reply: (req) => (req.url.endsWith('/token') ? {status: 200, headers: {}, body: JSON.stringify({access_token: 'a', refresh_token: REFRESH, scope: 'openid'})} : {status: 200, headers: {}, body: ''})});
  await browserGet(back(await narrow.url, {code: 'c'}));
  await assert.rejects(narrow.done, /not granted/);
  assert.ok(narrow.sent.some((r) => r.url.endsWith('/revoke')));
  for (const s of [denied, cancelled, slow, narrow]) assert.equal(s.tokens.value, null);
});

test('disconnect revokes, and keeps the token when Google does not answer', async () => {
  const tokens = memory(REFRESH);
  await assert.rejects(disconnect({tokens, send: async () => { throw new Error('offline'); }}), /kept so you can try again/);
  assert.equal(tokens.value, REFRESH);
  let sent;
  assert.match(await disconnect({tokens, send: async (req) => { sent = req; return {status: 200}; }}), /revoked/);
  assert.equal(new URLSearchParams(sent.body).get('token'), REFRESH);
  assert.ok(!sent.url.includes(REFRESH));
  assert.equal(tokens.value, null);
  assert.match(await disconnect({tokens: memory(REFRESH), send: async () => ({status: 400})}), /already invalid/);
  assert.match(await disconnect({tokens: memory(REFRESH), forget: true, send: async () => ({status: 503})}), /this computer only/);
});

test('the Keychain store passes the token on standard input only (stand-in system tool)', async () => {
  const calls = [];
  let kept = null;
  const run = (args, input) => {
    calls.push({args, input});
    if (args[0] === '-i') { kept = / -w (\S+)\n$/.exec(input)[1]; return {status: 0, stdout: ''}; }
    if (args[0] === 'find-generic-password') return kept ? {status: 0, stdout: `${kept}\n`} : {status: 44, stdout: ''};
    const status = kept ? 0 : 44;
    kept = null;
    return {status, stdout: ''};
  };
  const store = keychainStore({run, platform: 'darwin'});
  assert.equal(await store.get(), null);
  await store.set(REFRESH);
  assert.equal(await store.get(), REFRESH);
  assert.ok(calls.every((c) => !c.args.join(' ').includes(REFRESH)));
  await assert.rejects(store.set('bad token\ndelete-keychain'), /unexpected shape/);
  await store.delete();
  await store.delete();
  await assert.rejects(keychainStore({platform: 'darwin', run: () => ({status: 0, stdout: ''})}).set(REFRESH), /did not keep/);
  assert.throws(() => keychainStore({platform: 'linux', run}), /only built for macOS/);
});

test('an access token is renewed when it expires, and a revoked sign-in says so', async () => {
  let time = 0;
  let count = 0;
  let revoked = false;
  const source = tokenSource(async () => (revoked ? {status: 400, body: '{"error":"invalid_grant"}'} : {status: 200, body: JSON.stringify({access_token: `t${++count}`, expires_in: 3600})}), {clientId: 'c', refreshToken: async () => REFRESH, now: () => time});
  assert.equal(await source(), 't1');
  time = 3000_000;
  assert.equal(await source(), 't1');
  time = 3550_000;
  assert.equal(await source(), 't2');
  revoked = true;
  await assert.rejects(source(true), /Sign in to Google again \(invalid_grant\)/);
});

test('the network layer allows only a private upload and sign-in', async () => {
  const sent = [];
  const fetchImpl = async (url) => { sent.push(url); return json(200, {}); };
  const upload = networkTransport({gate: () => {}, allow: privateUploadOnly, fetchImpl});
  const start = (status) => ({method: 'POST', url: 'https://youtube.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', body: JSON.stringify({status})});
  await upload(start({privacyStatus: 'private'}));
  for (const bad of [
    start({privacyStatus: 'public'}),
    start({privacyStatus: 'private', publishAt: '2027-01-01T00:00:00Z'}),
    {method: 'PUT', url: 'https://youtube.googleapis.com/youtube/v3/videos?part=status'},
    {method: 'POST', url: 'https://youtube.googleapis.com/youtube/v3/commentThreads?part=snippet'},
    {method: 'DELETE', url: 'https://youtube.googleapis.com/youtube/v3/videos?id=x'},
    {method: 'PUT', url: 'https://evil.example/upload/youtube/v3/videos?upload_id=1'},
    {method: 'PUT', url: 'http://youtube.googleapis.com/upload/youtube/v3/videos?upload_id=1'},
    {method: 'PUT', url: 'https://youtube.googleapis.com.evil.example/upload/youtube/v3/videos?upload_id=1'},
  ]) await assert.rejects(upload(bad), /not allowed/, `${bad.method} ${bad.url}`);
  await assert.rejects(networkTransport({gate: () => {}, allow: oauthOnly, fetchImpl})(start({privacyStatus: 'private'})), /not allowed/);
  assert.equal(sent.length, 1);
});

// ---- the private upload, using Node's real fetch against a stand-in server on this computer ----
const google = async () => {
  const api = {log: [], override: null, stored: 0};
  api.server = await listen(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const entry = {method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks)};
    api.log.push(entry);
    const forced = api.override?.(entry);
    if (forced === 'drop') return req.socket.destroy();
    const reply = (status, body = {}, headers = {}) => { res.writeHead(status, headers); res.end(JSON.stringify(body)); };
    if (forced) return reply(...forced);
    if (req.url === '/token') return reply(200, {access_token: 'ya29.fake-access', expires_in: 3600});
    if (req.url.includes('uploadType=resumable')) { api.meta = JSON.parse(entry.body); return reply(200, {}, {location: 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=SESSION-SECRET'}); }
    if (req.url.includes('upload_id=')) {
      const [, range, total] = /bytes (\*|\d+-\d+)\/(\d+)/.exec(req.headers['content-range']);
      if (range !== '*') api.stored = Number(range.split('-')[1]) + 1;
      if (api.stored === Number(total)) return reply(201, {id: 'vidPRIVATE1', status: api.meta.status});
      return reply(308, {}, api.stored ? {range: `bytes=0-${api.stored - 1}`} : {});
    }
    return reply(200);
  });
  api.fetchImpl = (url, options) => fetch(`http://127.0.0.1:${api.server.address().port}${new URL(url).pathname}${new URL(url).search}`, options);
  api.close = () => { api.server.closeAllConnections(); api.server.close(); };
  return api;
};

const liveSetup = async (youtube = {}) => {
  const root = temp();
  const home = path.join(root, 'live');
  const folder = episodeFolder(root, {youtube});
  const app = createLiveApp({home});
  writeFileSync(path.join(home, 'live.json'), '{"youtube": true}');
  writeFileSync(path.join(home, 'google-client.json'), '{"installed": {"client_id": "cid", "client_secret": "GOCSPX-fake"}}');
  const {id, version} = await app.service.submit(folder);
  const api = await google();
  after(api.close);
  const upload = (more = {}) => uploadPrivate({id, home, env: ON, tokens: memory(REFRESH), confirm: async () => true, fetchImpl: api.fetchImpl, chunkSize: 8, ...more});
  const approve = () => app.service.approve(id, app.service.episode(id).version, 'owner', ['youtube']);
  const uploads = () => api.log.filter((r) => r.url.includes('videos'));
  return {root, home, folder, app, id, version, api, upload, approve, uploads};
};

test('an approved episode is uploaded once, as private, and nothing secret is recorded', async () => {
  const t = await liveSetup();
  await t.approve();
  const result = await t.upload();
  assert.deepEqual([result.state, result.videoId], ['published', 'vidPRIVATE1']);
  const first = t.uploads()[0];
  assert.equal(first.headers['x-upload-content-type'], 'video/mp4');
  assert.equal(Number(first.headers['x-upload-content-length']), 'content of demo-episode-landscape.mp4'.length);
  assert.match(first.url, /notifySubscribers=false/);
  assert.equal(t.api.meta.status.privacyStatus, 'private');
  const bytes = Buffer.concat(t.api.log.filter((r) => /^bytes \d/.test(r.headers['content-range'] ?? '')).map((r) => r.body));
  assert.equal(bytes.toString(), 'content of demo-episode-landscape.mp4');
  assert.ok(t.api.log.every((r) => !/commentThreads|captions/.test(r.url) && r.method !== 'DELETE'));
  const calls = t.api.log.length;
  await t.upload();
  assert.equal(t.api.log.length, calls); // running it again sends nothing
  const records = JSON.stringify([t.app.store.all('SELECT * FROM audit'), t.app.store.all('SELECT * FROM jobs')]);
  assert.doesNotMatch(records, /ya29|fake-refresh|GOCSPX|SESSION-SECRET/);
  if (process.platform !== 'win32') assert.equal(statSync(path.join(t.home, 'google-client.json')).mode & 0o777, 0o600);
});

test('nothing is sent without both switches, an approval and a confirmation', async () => {
  const t = await liveSetup();
  await assert.rejects(t.upload(), /Approve this episode/);
  await t.approve();
  await assert.rejects(t.upload({env: {}}), /is off/);
  await assert.rejects(t.upload({confirm: async () => false}), /Not confirmed/);
  await assert.rejects(t.upload({now: () => Date.now() + 100 * 3600_000}), /Approve this episode/);
  writeFileSync(path.join(t.home, 'live.json'), '{}');
  await assert.rejects(t.upload(), /live\.json/);
  assert.equal(t.api.log.length, 0);
});

test('first-upload mode cannot approve anything public, scheduled or for LinkedIn', async () => {
  const t = await liveSetup({visibility: 'public'});
  await assert.rejects(t.approve(), /set YouTube visibility to "private"/);
  const p = await liveSetup();
  await assert.rejects(p.app.service.approve(p.id, p.version, 'owner', ['youtube', 'linkedin']), /YouTube only/);
});

test('mock and live data folders cannot be mixed', async () => {
  const t = await liveSetup();
  assert.throws(() => createApp({home: t.home}), /belongs to live-private mode/);
  const mock = temp();
  createApp({home: mock}).close();
  assert.throws(() => createLiveApp({home: mock}), /belongs to mock mode/);
});

test('revoking approval or pausing stops the upload between chunks', async () => {
  for (const stop of ['pause', 'cancel']) {
    const t = await liveSetup();
    await t.approve();
    t.api.override = (r) => { if (/^bytes 8-/.test(r.headers['content-range'] ?? '')) { if (stop === 'pause') t.app.service.setPaused(true, 'owner'); else t.app.publisher.cancel(t.id, 'owner'); } };
    const result = await t.upload();
    assert.equal(result.state, stop === 'pause' ? 'queued' : 'cancelled');
    assert.equal(t.api.log.filter((r) => /^bytes \d/.test(r.headers['content-range'] ?? '')).length, 2);
  }
});

test('a dropped connection is resumed by the next run without a second video', async () => {
  const t = await liveSetup();
  await t.approve();
  t.api.override = (r) => (/^bytes 16-/.test(r.headers['content-range'] ?? '') ? 'drop' : null);
  assert.equal((await t.upload()).state, 'retry');
  t.api.override = null;
  t.app.store.run('UPDATE jobs SET next_at = 0');
  assert.equal((await t.upload()).state, 'published');
  assert.equal(t.api.log.filter((r) => r.url.includes('uploadType=resumable')).length, 1);
});

test('a rejected access token is renewed once; a reply saying "public" is raised', async () => {
  const t = await liveSetup();
  await t.approve();
  let rejected = false;
  t.api.override = (r) => (r.url.includes('uploadType=resumable') && !rejected ? (rejected = true, [401, {}]) : null);
  assert.equal((await t.upload()).state, 'published');
  assert.equal(t.api.log.filter((r) => r.url === '/token').length, 2);
  const p = await liveSetup();
  await p.approve();
  p.api.override = (r) => (/^bytes 32-/.test(r.headers['content-range'] ?? '') ? [201, {id: 'vidPUBLIC01', status: {privacyStatus: 'public'}}] : null);
  const result = await p.upload();
  assert.equal(result.state, 'outcome_unknown');
  assert.match(result.error, /not private/);
});

test('a revoked sign-in during upload asks to reconnect', async () => {
  const t = await liveSetup();
  await t.approve();
  t.api.override = (r) => (r.url === '/token' ? [400, {error: 'invalid_grant', error_description: 'SECRET-DETAIL'}] : null);
  const result = await t.upload();
  assert.equal(result.state, 'needs_reconnect');
  assert.doesNotMatch(result.error, /SECRET/);
  assert.equal(t.uploads().length, 0);
});

test('a dry run shows the requests without any network, sign-in, database or changed file', async () => {
  const root = temp();
  const folder = episodeFolder(root, {youtube: {visibility: 'public'}, ready: false});
  const before = readdirSync(root, {recursive: true}).sort().join();
  const manifest = readFileSync(path.join(folder, 'publish', 'publish.json'), 'utf8');
  const real = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('a dry run must not use the network'); };
  try {
    const out = (await dryRun(folder)).join('\n');
    assert.match(out, /DRY RUN/);
    assert.match(out, /Still to answer/);
    assert.match(out, /Would be refused at approval/);
    assert.match(out, /"privacyStatus":"private"/);
    assert.doesNotMatch(out, /commentThreads|captions\?/);
  } finally { globalThis.fetch = real; }
  assert.equal(readdirSync(root, {recursive: true}).sort().join(), before);
  assert.equal(readFileSync(path.join(folder, 'publish', 'publish.json'), 'utf8'), manifest);
  const source = readFileSync(fileURLToPath(new URL('../src/live/dryrun.mjs', import.meta.url)), 'utf8');
  assert.doesNotMatch(source, /transport\.mjs|tokens\.mjs|connect\.mjs|store\.mjs|app\.mjs/);
});

test('the command line refuses to act while live mode is off', async () => {
  const {spawnSync} = await import('node:child_process');
  const cli = fileURLToPath(new URL('../live.mjs', import.meta.url));
  const env = {...process.env, DRISHYAFORGE_PUBLISH_HOME: temp(), DRISHYAFORGE_PUBLISH_MODE: ''};
  for (const command of ['connect', 'upload', 'serve', 'submit', 'set-passphrase']) {
    const r = spawnSync(process.execPath, ['--no-warnings', cli, command, 'x'], {env, encoding: 'utf8', timeout: 15000});
    assert.equal(r.status, 1, command);
    assert.match(r.stderr, /is off/, command);
  }
});

test('the live review page says it is live and has no way to upload', async () => {
  const t = await liveSetup();
  const {startServer} = await import('../src/server.mjs');
  const server = await startServer({app: t.app, port: 0, tick: 0});
  const page = await (await fetch(`${server.url}/login`)).text();
  await server.close();
  assert.match(page, /LIVE, FIRST-UPLOAD MODE/);
  assert.doesNotMatch(page, /MOCK MODE/);
  await t.approve();
  await t.app.publisher.runDue();
  assert.equal(t.api.log.length, 0);
});
