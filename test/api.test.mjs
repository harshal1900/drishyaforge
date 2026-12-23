// REST API: security, the edit and approval flow, uploads, and hosted fail-closed rules. All media is mock text.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {request} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createEngine} from '../engine/index.mjs';
import {updateJob} from '../engine/jobs.mjs';
import {parseRange} from '../api/http.mjs';
import {configure, createApiServer} from '../api/server.mjs';

const none = async () => null;
const modules = (over = {}) => ({brain: none, templates: none, audio: none, assets: none, renderer: () => true, probe: () => true, ...over});
const engineIn = (dir) => createEngine({dir, deps: {startWorker: () => {}, inspect: async () => ({kind: 'video', duration: 5, width: 1920, height: 1080})}});

/** A plain HTTP client, because fetch will not let a test choose the Host header. */
const send = (port, method, url, {headers = {}, body} = {}) => new Promise((resolve, reject) => {
  const req = request({host: '127.0.0.1', port, method, path: url, headers}, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      let json;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      resolve({status: res.statusCode, headers: res.headers, text, json});
    });
  });
  req.on('error', reject);
  req.end(body);
});

const studio = async (t, {env = {}, hosted, ...options} = {}) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-web-'));
  const uiDir = path.join(root, 'ui');
  mkdirSync(uiDir);
  for (const file of ['index.html', 'app.js', 'app.css']) writeFileSync(path.join(uiDir, file), `mock ${file}`);
  const config = await configure({DF_PORT: '0', ...env}, {hosted});
  const engine = options.engine ?? engineIn(path.join(root, 'projects'));
  const server = createApiServer(config, {engine, uiDir, modules: modules(options.modules)});
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); rmSync(root, {recursive: true, force: true}); });
  return {root, engine, port: server.address().port};
};

/** Behaves like the studio page: holds the cookie and CSRF token. */
const browser = async (port, {host = `127.0.0.1:${port}`, scheme = 'http', headers = {}} = {}) => {
  const first = await send(port, 'GET', '/api/v1/session', {headers: {host, ...headers}});
  assert.equal(first.status, 200, first.text);
  const cookie = first.headers['set-cookie'][0].split(';')[0];
  const base = {host, cookie, ...headers};
  const call = (method, url, body, extra = {}) => send(port, method, url, {
    headers: {...base, ...(method === 'GET' ? {} : {origin: `${scheme}://${host}`, 'x-df-csrf': first.json.csrf, 'content-type': 'application/json'}), ...extra},
    body: body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body),
  });
  return {call, csrf: first.json.csrf, cookie, setCookie: first.headers['set-cookie'][0]};
};

const scene = {id: 's1', duration: 4, layers: [{id: 'l1', type: 'title', text: 'Hello'}], narration: [{id: 'n1', text: 'Hello there'}]};
const newProject = async (web) => (await web.call('POST', '/api/v1/projects', {name: 'Demo'})).json;

test('local mode listens only on loopback and hosted mode fails closed', async () => {
  await assert.rejects(configure({DF_HOST: '0.0.0.0'}), /only listens/);
  await assert.rejects(configure({DF_MODE: 'public'}), /local or hosted/);
  const good = {authenticate: () => null, engineFor: () => null, entitlements: {check: () => ({allowed: true})}, secureCookies: true};
  const env = {DF_MODE: 'hosted', DF_ALLOWED_HOSTS: 'studio.example'};
  for (const missing of ['authenticate', 'engineFor', 'entitlements']) await assert.rejects(configure(env, {hosted: {...good, [missing]: undefined}}), /refusing to start/);
  await assert.rejects(configure(env, {hosted: {...good, secureCookies: false}}), /secure cookies/);
  await assert.rejects(configure({DF_MODE: 'hosted'}, {hosted: good}), /DF_ALLOWED_HOSTS/);
});

test('unknown hosts, missing sessions and cross-site writes are refused', async (t) => {
  const {port} = await studio(t);
  assert.equal((await send(port, 'GET', '/api/v1/session', {headers: {host: 'attacker.example'}})).status, 421);
  assert.equal((await send(port, 'GET', '/api/v1/projects', {headers: {host: `127.0.0.1:${port}`}})).status, 403);
  const web = await browser(port);
  assert.match(web.setCookie, /HttpOnly; SameSite=Strict/);
  for (const headers of [{origin: 'http://attacker.example'}, {'x-df-csrf': 'wrong'}, {'sec-fetch-site': 'cross-site'}]) {
    assert.equal((await web.call('POST', '/api/v1/projects', {name: 'x'}, headers)).status, 403);
  }
  assert.equal((await web.call('POST', '/api/v1/projects', {name: 'x'}, {'content-type': 'text/plain'})).status, 415);
  assert.equal((await web.call('POST', '/api/v1/projects', {name: 'x', dir: '/etc'})).status, 400);
  const page = await send(port, 'GET', '/', {headers: {host: `127.0.0.1:${port}`}});
  assert.match(page.headers['content-security-policy'], /default-src 'none'/);
  assert.equal(page.headers['x-content-type-options'], 'nosniff');
  assert.equal((await send(port, 'GET', '/../package.json', {headers: {host: `127.0.0.1:${port}`}})).status, 404);
});

test('an invalid brief creates nothing', async (t) => {
  const {port, engine} = await studio(t);
  const web = await browser(port);
  assert.equal((await web.call('POST', '/api/v1/projects', {name: 'Bad', brief: {formats: []}})).json.error.code, 'VALIDATION_FAILED');
  assert.equal(engine.listProjects().length, 0);
});

test('edits are proposed, applied against a base revision, and restorable', async (t) => {
  const {port} = await studio(t);
  const web = await browser(port);
  const project = await newProject(web);
  const ops = [{op: 'addScene', scene}];
  const proposed = await web.call('POST', `/api/v1/projects/${project.id}/propose`, {ops});
  assert.equal(proposed.json.changes[0].kind, 'added');
  assert.equal((await web.call('GET', `/api/v1/projects/${project.id}`)).json.revision, 1);
  const applied = await web.call('POST', `/api/v1/projects/${project.id}/edits`, {ops, baseRevision: 1});
  assert.equal(applied.json.revision, 2);
  assert.equal((await web.call('POST', `/api/v1/projects/${project.id}/edits`, {ops, baseRevision: 1})).status, 409);
  const restored = await web.call('POST', `/api/v1/projects/${project.id}/restore`, {revision: 1, baseRevision: 2});
  assert.equal(restored.json.doc.timeline.scenes.length, 0);
  assert.equal((await web.call('POST', `/api/v1/projects/${project.id}/edits`, {ops: [{op: 'addAsset', asset: {}}], baseRevision: 3})).json.error.code, 'OP_UNKNOWN');
  const captions = await web.call('GET', `/api/v1/projects/${project.id}/export/captions.srt?revision=2`);
  assert.match(captions.text, /Hello there/);
});

test('uploads are confined, typed and size limited; playback supports ranges', async (t) => {
  const {port, engine} = await studio(t, {env: {DF_MAX_UPLOAD_MB: '1'}});
  const web = await browser(port);
  const {id} = await newProject(web);
  const upload = (name, body) => web.call('POST', `/api/v1/projects/${id}/assets`, body, {
    'content-type': 'application/octet-stream',
    'x-df-asset': Buffer.from(JSON.stringify({name, rights: {status: 'owned'}})).toString('base64url'),
  });
  assert.equal((await upload('page.html', Buffer.from('<script>'))).json.error.code, 'BAD_SOURCE');
  const lied = await web.call('POST', `/api/v1/projects/${id}/assets`, Buffer.from('x'), {'content-type': 'image/png', 'x-df-asset': Buffer.from(JSON.stringify({name: 'clip.mp4', rights: {status: 'owned'}})).toString('base64url')});
  assert.equal(lied.json.error.code, 'BAD_SOURCE');
  assert.equal((await upload('big.mp4', Buffer.alloc(1024 * 1024 + 1))).status, 413);
  // Refused without reading the body: the whole answer must still arrive, and the connection must stay usable.
  const early = await upload('page.html', Buffer.alloc(3 * 1024 * 1024));
  assert.equal(early.json.error.code, 'BAD_SOURCE');
  assert.notEqual(early.headers.connection, 'close');
  const stored = await upload('../../etc/clip.mp4', Buffer.from('0123456789'));
  assert.equal(stored.status, 200, stored.text);
  assert.equal(stored.json.asset.name, 'clip.mp4');
  assert.equal(stored.json.asset.file, undefined);
  const content = `/api/v1/projects/${id}/assets/${stored.json.asset.id}/content`;
  const part = await web.call('GET', content, undefined, {range: 'bytes=2-4'});
  assert.equal(part.status, 206);
  assert.equal(part.text, '234');
  assert.equal(part.headers['content-range'], 'bytes 2-4/10');
  assert.equal((await web.call('GET', content, undefined, {range: 'bytes=40-'})).status, 416);
  assert.equal(engine.getProject(id).doc.assets.length, 1);
});

test('range headers', () => {
  assert.deepEqual(parseRange('bytes=-3', 10), {start: 7, end: 9});
  assert.deepEqual(parseRange('bytes=5-99', 10), {start: 5, end: 9});
  assert.equal(parseRange('bytes=10-', 10), false);
  assert.equal(parseRange('items=1-2', 10), null);
});

test('approval needs a watched render of this revision, and a final render needs approval', async (t) => {
  const {port, engine} = await studio(t);
  const web = await browser(port);
  const {id} = await newProject(web);
  let project = (await web.call('POST', `/api/v1/projects/${id}/edits`, {ops: [{op: 'addScene', scene}], baseRevision: 1})).json;
  const render = (quality, extra = {}) => web.call('POST', `/api/v1/projects/${id}/jobs`, {formats: ['landscape'], quality, revision: project.revision, ...extra});
  const approve = (kind) => web.call('POST', `/api/v1/projects/${id}/approvals`, {kind, revision: project.revision, hash: project.hash, by: 'Test Person', confirm: true});

  assert.equal((await render('final', {confirm: true})).json.error.code, 'APPROVAL_REQUIRED');
  assert.equal((await approve('preview')).json.error.code, 'NOTHING_TO_APPROVE');

  const queued = (await render('preview')).json;
  assert.equal(queued.state, 'queued');
  assert.equal(queued.pid, undefined);
  assert.equal((await render('preview')).json.id, queued.id); // no duplicate render
  assert.equal((await web.call('POST', `/api/v1/projects/${id}/jobs/${queued.id}/cancel`, {})).json.state, 'cancelled');
  const retried = (await web.call('POST', `/api/v1/projects/${id}/jobs/${queued.id}/retry`, {})).json;
  assert.notEqual(retried.id, queued.id);

  const out = path.join(engine.projectDir(id), 'exports', retried.id);
  mkdirSync(out, {recursive: true});
  writeFileSync(path.join(out, 'preview.mp4'), 'mock video');
  updateJob(engine.projectDir(id), retried.id, {state: 'done', artifacts: [{name: 'preview.mp4', kind: 'video', bytes: 10}]});
  const file = `/api/v1/projects/${id}/jobs/${retried.id}/files/preview.mp4`;
  assert.match((await web.call('GET', `${file}?download=1`)).headers['content-disposition'], /^attachment/);
  assert.equal((await web.call('GET', `/api/v1/projects/${id}/jobs/${retried.id}/files/..%2Fmeta.json`)).status, 404);

  assert.equal((await approve('preview')).json.approvals[0].by, 'Test Person');
  assert.equal((await render('final', {confirm: true})).status, 200);
  project = (await web.call('POST', `/api/v1/projects/${id}/edits`, {ops: [{op: 'updateScene', sceneId: 's1', changes: {duration: 5}}], baseRevision: project.revision})).json;
  assert.equal(project.approvals.length, 0); // an edit leaves approval behind
  assert.equal((await render('final', {confirm: true})).json.error.code, 'APPROVAL_REQUIRED');
});

test('the planner is unavailable when absent, needs consent when remote, and never applies', async (t) => {
  const bare = await studio(t);
  const one = await browser(bare.port);
  const first = await newProject(one);
  assert.equal((await one.call('POST', `/api/v1/projects/${first.id}/plan`, {request: 'shorter'})).status, 501);

  const brain = async () => ({
    providerStatus: () => ({id: 'mock', remote: true, configured: true}),
    planRequest: async () => ({ops: [{op: 'addScene', scene}], questions: [], explanation: 'Adds a scene', provider: 'mock'}),
  });
  const {port, engine} = await studio(t, {modules: {brain}});
  const web = await browser(port);
  const {id} = await newProject(web);
  assert.equal((await web.call('POST', `/api/v1/projects/${id}/plan`, {request: 'add a title'})).json.error.code, 'CONSENT_REQUIRED');
  const plan = await web.call('POST', `/api/v1/projects/${id}/plan`, {request: 'add a title', consent: true});
  assert.equal(plan.json.changes.length, 1);
  assert.equal(engine.getProject(id).revision, 1);
  const bad = await web.call('POST', `/api/v1/projects/${id}/plan`, {request: 'add a title', consent: true, context: {selection: {sceneId: '../x'}}});
  assert.equal(bad.json.error.code, 'BAD_REQUEST');
});

test('hosted mode takes the tenant from sign-in only and limits roles', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-tenants-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const users = {alice: {tenantId: 'a', userId: 'alice', role: 'owner'}, bob: {tenantId: 'b', userId: 'bob', role: 'viewer'}};
  const hosted = {
    authenticate: (req) => users[req.headers['x-test-user']] ?? null,
    engineFor: (tenant) => engineIn(path.join(root, tenant)),
    entitlements: {check: async () => ({allowed: false, reason: 'no credits'})},
    secureCookies: true,
  };
  const {port} = await studio(t, {hosted, env: {DF_MODE: 'hosted', DF_ALLOWED_HOSTS: 'studio.example'}});
  const host = 'studio.example';
  assert.equal((await send(port, 'GET', '/api/v1/session', {headers: {host}})).status, 401);
  const alice = await browser(port, {host, scheme: 'https', headers: {'x-test-user': 'alice'}});
  assert.match(alice.setCookie, /Secure/);
  const {id} = await newProject(alice);
  const bob = await browser(port, {host, scheme: 'https', headers: {'x-test-user': 'bob'}});
  assert.equal((await bob.call('GET', `/api/v1/projects/${id}`)).status, 404);
  assert.equal((await bob.call('POST', '/api/v1/projects', {name: 'x'})).status, 403);
  await alice.call('POST', `/api/v1/projects/${id}/edits`, {ops: [{op: 'addScene', scene}], baseRevision: 1});
  assert.equal((await alice.call('POST', `/api/v1/projects/${id}/jobs`, {formats: ['landscape'], quality: 'preview', revision: 2})).status, 402);
});
