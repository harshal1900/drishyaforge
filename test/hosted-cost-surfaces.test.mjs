// Every hosted surface, one by one: no provider cost reaches a caller who is not a cost administrator, also when an
// embedding application writes the response itself. A new route or tool has to be added here. Mocks only.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {request} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {test} from 'node:test';
import {ROUTES} from '../api/api.mjs';
import {configure, createApiServer} from '../api/server.mjs';
import {sentAsIs} from '../engine/costs.mjs';
import {EngineError} from '../engine/schema.mjs';
import {configureHttp, createMcpHttpServer} from '../mcp/http.mjs';
import {REMOTE_TOOLS} from '../mcp/remote-tools.mjs';

const SECRET = '7.7777';
const poison = {
  costUsd: 7.7777, estimatedUsd: 7.7777, spentUsd: 7.7777, price: 7.7777, usage: {calls: 7.7777}, providerUsage: {x: 7.7777},
  media: {maxUsd: 7.7777}, limits: {budgetUsd: 7.7777, maxRequestUsd: 7.7777}, metrics: {voice: 7.7777},
  message: `it cost $${SECRET}`, warnings: [`over ${SECRET} USD`], details: [`$${SECRET}`], explanation: `$${SECRET}`, error: `${SECRET} USD`,
};
const money = () => new EngineError('BUDGET_EXCEEDED', `the budget of $${SECRET} is used`, [{path: 'x', message: `${SECRET} USD`}]);

const send = (port, method, url, {headers = {}, body} = {}) => new Promise((resolve, reject) => {
  const req = request({host: '127.0.0.1', port, method, path: url, headers}, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve({status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8')}));
  });
  req.on('error', reject);
  req.end(body);
});
const listen = async (t, server) => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => server.close()); return server.address().port; };

const ALL_ROUTES = `
GET providers
GET projects/:/providers
POST projects/:/media/search
GET projects/:/media/thumbnail
POST projects/:/media
POST projects/:/generate/estimate
POST projects/:/generate
POST projects/:/transcribe/estimate
POST projects/:/transcribe
GET projects/:/generate/jobs
POST projects/:/generate/jobs/:/cancel
POST projects/:/generate/jobs/:
POST projects/:/asset-plan
POST projects/:/sound
GET catalog
POST projects/:/catalog
POST projects/:/compose
GET projects/:/quarantine
GET projects/:/quarantine/:
POST projects/:/quarantine/purge
GET projects/:/deliverable
POST projects/:/assets/:/confirmations
GET projects/:/voice-consents
POST projects/:/voice-consents
GET projects/:/voice-plan
POST projects/:/rigs
POST projects/:/mouth-cues
POST projects/:/align
POST projects/:/transcribe-local
POST projects/:/align-local
POST projects/:/beats
POST projects/:/beat-edits
POST projects/:/music-cue
POST projects/:/framing
GET projects/:/assets/:/timemap
GET projects/:/storyboard
POST projects/:/storyboard
POST projects/:/storyboard/approvals
GET projects/:/continuity
POST projects/:/research
POST projects/:/research/discover
POST projects/:/broll
POST projects/:/revise
POST projects/:/variants
POST projects/:/motion
POST projects/:/review
GET projects/:/assets/:/footage
POST projects/:/assets/:/footage
POST projects/:/slides
POST capture
POST projects/:/capture
POST projects/:/capture/run
GET session
GET capabilities
GET credits
GET templates
GET projects
POST projects
GET projects/:
PATCH projects/:
POST projects/:/duplicate
GET projects/:/revisions
GET projects/:/revisions/#
POST projects/:/restore
POST projects/:/propose
POST projects/:/edits
POST projects/:/plan
POST projects/:/subjects
POST projects/:/template
POST projects/:/transcript
POST projects/:/cuts
POST projects/:/assets
PATCH projects/:/assets/:
POST projects/:/assets/:/derive
GET projects/:/assets/:/content
GET projects/:/assets/:/waveform
GET projects/:/layout
GET projects/:/jobs
POST projects/:/jobs
POST projects/:/jobs/:/cancel
POST projects/:/jobs/:/retry
GET projects/:/jobs/:/qa
GET projects/:/jobs/:/files/:
POST projects/:/approvals
GET projects/:/export/*
`.trim().split('\n');
/** Routes that write the response themselves instead of returning a value; each was checked for what it sends. */
const WRITE_THEMSELVES = ['GET projects/:/media/thumbnail', 'GET projects/:/assets/:/content', 'GET projects/:/jobs/:/files/:', 'GET projects/:/export/*'];
const nameOf = (r) => `${r.method} ${r.pattern.source.replaceAll('\\/', '/').replace(/^\^\/api\/v1\/|\$$/g, '').replaceAll('([^/]+)', ':').replace('(\\d+)', '#').replace(/\(captions[^)]*\)/, '*')}`;

test('the REST routes are the ones reviewed for provider costs', () => {
  assert.deepEqual(ROUTES.map(nameOf).sort(), [...ALL_ROUTES].sort());
  assert.deepEqual(ROUTES.filter((r) => /ctx\.res\b/.test(String(r.handler))).map(nameOf).sort(), [...WRITE_THEMSELVES].sort());
});

const hostedServer = async (t, {extension, webhook} = {}) => {
  // Every engine call answers with money, or fails with a message that names it.
  const engine = new Proxy({}, {get: (_, name) => {
    if (name === 'then') return undefined;
    if (name === 'requireScanning') return () => {};
    if (name === 'projectDir') return () => path.join(tmpdir(), 'df-no-such-project');
    return () => {
      if (/^(plan|propose|apply|create|find|search)/.test(String(name))) throw money();
      return {...poison, revision: 1, hash: 'h', doc: {assets: [], brief: {}, timeline: {scenes: []}, transcripts: {}}};
    };
  }});
  const users = {customer: {tenantId: 'a', userId: 'customer', role: 'owner'}, operator: {tenantId: 'a', userId: 'operator', role: 'owner'}};
  const hosted = {
    authenticate: (req) => users[req.headers['x-test-user']] ?? null, engineFor: () => engine, secureCookies: true,
    entitlements: {check: async () => ({allowed: true})}, isCostAdmin: (u) => u.userId === 'operator',
    credits: {consumption: async () => ({used: 1, ...poison}), quote: async () => 1},
  };
  const config = await configure({DF_PORT: '0', DF_MODE: 'hosted', DF_ALLOWED_HOSTS: 'studio.example'}, {hosted});
  const port = await listen(t, createApiServer(config, {extension, webhook, modules: {brain: async () => null, assets: async () => null, audio: async () => ({voiceCapabilities: () => poison}), templates: async () => ({listTemplates: () => [poison]}), renderer: () => true, probe: () => true}}));
  const call = async (user, method, url, body) => {
    const headers = {host: 'studio.example', 'x-test-user': user};
    const session = await send(port, 'GET', '/api/v1/session', {headers});
    Object.assign(headers, {cookie: session.headers['set-cookie'][0].split(';')[0], 'x-df-csrf': JSON.parse(session.text).csrf, origin: 'https://studio.example', 'content-type': 'application/json'});
    return send(port, method, url, {headers, body: method === 'GET' ? undefined : JSON.stringify(body ?? {})});
  };
  return {port, call};
};

test('every REST route answers a customer without provider costs, in results and in errors', async (t) => {
  t.mock.method(console, 'error', () => {});
  const {call} = await hostedServer(t);
  for (const route of ALL_ROUTES) {
    const [method, pattern] = route.split(' ');
    const paths = pattern.endsWith('*') ? ['captions.srt', 'captions.vtt', 'transcript.txt', 'credits.txt', 'manifest.json'].map((f) => pattern.replace('*', f)) : [pattern];
    for (const one of paths) {
      const found = await call('customer', method, `/api/v1/${one.replaceAll(':', 'x').replace('#', '1')}`);
      assert.ok(!found.text.includes(SECRET), `${route}: ${found.text}`);
    }
  }
  // The same poisoned answer does reach the administrator, so the check above can fail.
  assert.ok((await call('operator', 'GET', '/api/v1/projects/x/jobs/x/qa')).text.includes(SECRET));
});

const writes = {
  json: (res) => { res.writeHead(200, {'Content-Type': 'application/json', 'Content-Length': 999, 'X-Cost-Usd': SECRET}); res.end(JSON.stringify({...poison, ok: true})); },
  chunks: (res) => { res.statusCode = 201; res.setHeader('Content-Type', 'application/json'); const text = JSON.stringify(poison); res.write(text.slice(0, 20)); res.end(text.slice(20)); },
  untyped: (res) => res.end(JSON.stringify(poison)),
  text: (res) => { res.setHeader('Content-Type', 'text/plain'); res.end(`paid $${SECRET}`); },
  lines: (res) => { res.setHeader('Content-Type', 'text/plain'); res.end(`{"costUsd":${SECRET}}\n{"costUsd":1}\n`); },
  csv: (res) => { res.writeHead(200, {'Content-Type': 'text/csv'}); res.end(`provider,cost\nx,${SECRET}\n`); },
  bytes: (res) => { res.writeHead(200, {'Content-Type': 'application/octet-stream'}); res.end(JSON.stringify(poison)); },
  stream: (res) => pipeline(Readable.from([JSON.stringify(poison)]), res),
  video: (res) => { res.writeHead(206, {'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-4/9'}); return pipeline(Readable.from([Buffer.from('bytes')]), res); },
  redirect: (res) => { res.writeHead(302, {Location: '/elsewhere'}); res.end(); },
  thrown: () => { throw money(); },
  returned: () => poison,
};

test('what an extension or webhook writes itself is filtered for a customer, and withheld when it cannot be', async (t) => {
  t.mock.method(console, 'error', () => {});
  const handler = ({res, url}) => writes[url.pathname.split('/').at(-1)](res);
  const {port, call} = await hostedServer(t, {extension: handler, webhook: handler});
  for (const name of Object.keys(writes)) {
    for (const found of [await call('customer', 'GET', `/api/x/${name}`), await send(port, 'GET', `/api/hooks/${name}`, {headers: {host: 'studio.example'}})]) {
      assert.ok(!found.text.includes(SECRET) && !JSON.stringify(found.headers).includes(SECRET), `${name}: ${found.text}`);
    }
  }
  const got = async (name) => call('customer', 'GET', `/api/x/${name}`);
  assert.equal(JSON.parse((await got('json')).text).ok, true);
  assert.equal((await got('chunks')).status, 201);
  assert.equal((await got('text')).text, 'paid <amount>');
  for (const name of ['lines', 'csv', 'bytes']) assert.equal((await got(name)).status, 500, name);
  const video = await got('video');
  assert.deepEqual([video.status, video.text, video.headers['content-range']], [206, 'bytes', 'bytes 0-4/9']);
  const redirect = await got('redirect');
  assert.deepEqual([redirect.status, redirect.headers.location], [302, '/elsewhere']);
  // The administrator gets the real response, unchanged.
  assert.ok((await call('operator', 'GET', '/api/x/csv')).text.includes(SECRET));
});

test('every way of writing headers is filtered, and a broken answer ends instead of waiting', async (t) => {
  t.mock.method(console, 'error', () => {});
  const csv = `provider,cost\nx,${SECRET}\n`;
  const ways = {
    flat: (res) => { res.writeHead(200, ['Content-Type', 'text/csv']); res.end(csv); },
    pairs: (res) => { res.writeHead(200, 'OK', [['Content-Type', 'text/csv']]); res.end(csv); },
    noReason: (res) => { res.writeHead(200, null, {'Content-Type': 'text/csv'}); res.end(csv); },
    badHeader: (res) => { res.setHeader('ETag', undefined); res.end('a'); },
    badStatus: (res) => { res.statusCode = 7; res.end('a'); },
    failedSource: (res) => { res.setHeader('Content-Type', 'text/plain'); return pipeline(Readable.from((async function* () { yield 'a'; throw new Error('gone'); })()), res).catch(() => {}); },
    twice: (res) => { res.setHeader('Content-Type', 'text/plain'); res.end('first'); res.end('second'); res.write('third'); },
    more: (res) => { res.appendHeader('Set-Cookie', 'a=1'); res.appendHeader('Set-Cookie', 'b=2'); res.flushHeaders(); res.end(); },
  };
  const {call} = await hostedServer(t, {extension: ({res, url}) => ways[url.pathname.split('/').at(-1)](res)});
  for (const name of ['flat', 'pairs', 'noReason', 'badStatus']) {
    const found = await call('customer', 'GET', `/api/x/${name}`);
    assert.equal(found.status, 500, name);
    assert.ok(!found.text.includes(SECRET), name);
  }
  // Refused where the real response refuses it, so the server answers with its own error.
  assert.equal((await call('customer', 'GET', '/api/x/badHeader')).status, 500);
  await assert.rejects(call('customer', 'GET', '/api/x/failedSource'));
  assert.equal((await call('customer', 'GET', '/api/x/twice')).text, 'first');
  assert.deepEqual((await call('customer', 'GET', '/api/x/more')).headers['set-cookie'], ['a=1', 'b=2']);
});

test('a customer still sees their own credit consumption', async (t) => {
  const {call} = await hostedServer(t);
  assert.equal(JSON.parse((await call('customer', 'GET', '/api/v1/credits')).text).used, 1);
});

test('local mode is unchanged: an extension writes what it likes', async (t) => {
  const config = await configure({DF_PORT: '0'});
  const port = await listen(t, createApiServer(config, {engine: {}, extension: ({res}) => writes.csv(res)}));
  const host = {host: `127.0.0.1:${port}`};
  const session = await send(port, 'GET', '/api/v1/session', {headers: host});
  const found = await send(port, 'GET', '/api/x/csv', {headers: {...host, cookie: session.headers['set-cookie'][0].split(';')[0]}});
  assert.ok(found.text.includes(SECRET));
});

const env = {DF_MCP_MODE: 'remote', DF_MCP_ISSUER: 'https://id.example', DF_MCP_RESOURCE_URL: 'https://mcp.example/mcp', DF_MCP_JWKS_URI: 'https://id.example/jwks',
  DF_MCP_TRUSTED_PROXY: '1', DF_MCP_ALLOWED_HOSTS: 'mcp.example', DF_MCP_RATE_PER_MINUTE: '1000'};

test('every remote MCP tool answers a customer without provider costs, in results and in errors', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-surfaces-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  // The names the remote server offers; the file and credit tools are added by mcp/serve-http.mjs.
  const names = [...REMOTE_TOOLS, 'upload_url_create', 'download_url_create', 'credits_get'];
  let fail = false;
  const tools = names.map((name) => ({name, description: '', annotations: {readOnlyHint: true}, inputSchema: {}, parse: (data) => ({success: true, data}),
    run: () => { if (fail) throw money(); return poison; }}));
  const port = await listen(t, createMcpHttpServer(configureHttp({...env, DF_MCP_TENANTS_DIR: dir}), {tools, contextFor: () => ({}), audit: () => {},
    verifier: async () => ({tenant: 'a', subject: 's', scopes: ['df:read', 'df:write', 'df:render']})}));
  const headers = {host: 'mcp.example', authorization: 'Bearer x', 'content-type': 'application/json', accept: 'application/json'};
  for (fail of [false, true]) {
    for (const name of names) {
      const found = await send(port, 'POST', '/mcp', {headers, body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name}})});
      assert.equal(found.status, 200, name);
      assert.ok(!found.text.includes(SECRET), `${name}: ${found.text}`);
    }
  }
});

test('a remote MCP file handler of the embedder\'s own is filtered too', async (t) => {
  t.mock.method(console, 'error', () => {});
  const files = async ({res, pathname}) => { if (!pathname.startsWith('/own/')) return false; writes[pathname.slice(5)](res); return true; };
  const dir = mkdtempSync(path.join(tmpdir(), 'df-surfaces-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const port = await listen(t, createMcpHttpServer(configureHttp({...env, DF_MCP_TENANTS_DIR: dir}), {tools: [], audit: () => {}, files, verifier: async () => ({})}));
  for (const name of ['json', 'text', 'csv', 'bytes', 'lines']) {
    const found = await send(port, 'GET', `/own/${name}`, {headers: {host: 'mcp.example'}});
    assert.ok(!found.text.includes(SECRET), `${name}: ${found.text}`);
  }
});

test('only media and the customer\'s own text files are sent unread', () => {
  for (const name of ['video-landscape.mp4', 'poster-square.png', 'stem-music.wav', 'captions.srt', 'captions.vtt', 'transcript.txt', 'credits.txt']) assert.ok(sentAsIs(name), name);
  for (const name of ['manifest.json', 'usage.csv', 'worker.log', 'ledger']) assert.ok(!sentAsIs(name), name);
});
