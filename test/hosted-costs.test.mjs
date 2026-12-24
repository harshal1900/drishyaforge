// Hosted surfaces: provider costs for administrators only, own credits for customers, and no unscanned upload. Mocks only.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {request} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {tenantKey} from '../mcp/auth.mjs';
import {configureHttp, createMcpHttpServer} from '../mcp/http.mjs';
import {fileRoutes} from '../mcp/file-routes.mjs';
import {createSigner} from '../api/signed.mjs';
import {configure, createApiServer} from '../api/server.mjs';
import {creditConsumption, redactCosts} from '../engine/costs.mjs';
import {requireScanning} from '../engine/assets/screen.mjs';
import {createEngine} from '../engine/index.mjs';
import {updateJob} from '../engine/jobs.mjs';

const temp = (t) => { const d = mkdtempSync(path.join(tmpdir(), 'df-costs-')); t.after(() => rmSync(d, {recursive: true, force: true})); return d; };
const manifest = {providerUsage: {byKind: {voice: {reportedUsd: 1.25}}}, metrics: {totalMs: 5, voice: {providers: {x: {lines: 2, estimatedUsd: 0.5}}}}, warnings: ['cost $1.25 was high']};
const clean = {metrics: {totalMs: 5}, warnings: ['cost <amount> was high']};

test('costs are removed at any depth and the customer\'s own words are not', () => {
  assert.deepEqual(redactCosts(manifest), clean);
  const doc = {title: 'Only $5', price: 3};
  assert.deepEqual(redactCosts({jobs: [{media: {consent: true, maxUsd: 2}, providerUsage: {}, problems: [{code: 'X', message: 'needs 0.0100 USD'}]}], doc, cost: {modelUsd: 1, revoice: []}}),
    {jobs: [{media: {consent: true}, problems: [{code: 'X', message: 'needs <amount>'}]}], doc, cost: {revoice: []}});
});

test('a ledger answer keeps only credit fields, and only for the tenant asked', async () => {
  const meter = {consumption: async (tenant) => ({used: tenant === 'a' ? 7 : 99, costUsd: 3, entries: [{kind: 'voice', credits: 7, usd: 0.4}]})};
  assert.deepEqual(await creditConsumption(meter, 'a'), {used: 7, entries: [{kind: 'voice', credits: 7}]});
  await assert.rejects(creditConsumption(undefined, 'a'), {code: 'NOT_AVAILABLE'});
});

test('an engine that cannot require a scan is refused', () => {
  assert.throws(() => requireScanning({importAsset() {}}), /refusing/);
});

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
const listen = async (t, server) => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); t.after(() => server.close()); return server.address().port; };

/** A finished job with a manifest holding costs. */
const finished = (engine) => {
  const {id} = engine.createProject({name: 'p', brief: {formats: ['landscape']}});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 'a', type: 'title', duration: 2, props: {title: 'T'}}}], {baseRevision: 1});
  const job = engine.requestRender(id, {start: false}).id;
  const folder = path.join(engine.projectDir(id), 'exports', job);
  mkdirSync(folder, {recursive: true});
  writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify(manifest));
  updateJob(engine.projectDir(id), job, {state: 'done', artifacts: [{name: 'manifest.json', kind: 'manifest', bytes: 1}], media: {consent: true, maxUsd: 4}});
  return {id, job};
};

test('REST: only the configured administrator sees money; a customer reads their own credits', async (t) => {
  const root = temp(t);
  const users = {owner: {tenantId: 'a', userId: 'owner', role: 'admin'}, operator: {tenantId: 'a', userId: 'operator', role: 'owner'}};
  const engines = new Map();
  const engineFor = (tenant) => {
    if (!engines.has(tenant)) engines.set(tenant, createEngine({dir: path.join(root, tenant), deps: {startWorker: () => {}}}));
    return engines.get(tenant);
  };
  const hosted = {
    authenticate: (req) => users[req.headers['x-test-user']] ?? null, engineFor, secureCookies: true,
    entitlements: {check: async () => ({allowed: true})}, isCostAdmin: (user) => user.userId === 'operator',
    billingFor: () => ({reserve: async () => ({allowed: true})}),
    credits: {consumption: async (tenantId) => ({used: tenantId === 'a' ? 12 : 0}), quote: async () => 30},
  };
  const config = await configure({DF_PORT: '0', DF_MODE: 'hosted', DF_ALLOWED_HOSTS: 'studio.example'}, {hosted});
  const port = await listen(t, createApiServer(config, {modules: {brain: async () => null, assets: async () => null, renderer: () => true, probe: () => true}}));
  const {id, job} = finished(engineFor('a'));
  const sessions = new Map();
  const head = async (user) => {
    if (!sessions.has(user)) sessions.set(user, await send(port, 'GET', '/api/v1/session', {headers: {host: 'studio.example', 'x-test-user': user}}));
    const found = sessions.get(user);
    return {host: 'studio.example', 'x-test-user': user, cookie: found.headers['set-cookie'][0].split(';')[0], 'x-df-csrf': found.json.csrf};
  };
  const get = async (user, url) => send(port, 'GET', `/api/v1/${url}`, {headers: await head(user)});
  const file = `projects/${id}/jobs/${job}/files/manifest.json`;
  assert.deepEqual((await get('owner', file)).json, clean);
  assert.deepEqual((await get('operator', file)).json, manifest);
  assert.equal((await get('owner', `projects/${id}/jobs`)).json[0].media.maxUsd, undefined);
  assert.equal((await get('operator', `projects/${id}/jobs`)).json[0].media.maxUsd, 4);
  const limits = (await get('owner', `projects/${id}/providers`)).json;
  assert.equal(limits.spentUsd, undefined);
  assert.equal(limits.limits.budgetUsd, undefined);
  assert.equal(typeof (await get('operator', `projects/${id}/providers`)).json.spentUsd, 'number');
  assert.deepEqual((await get('owner', 'credits')).json, {used: 12});

  // Amounts in money are refused from customers, so prices cannot be found by trying.
  const post = async (url, body) => send(port, 'POST', `/api/v1/${url}`, {body: JSON.stringify(body), headers: {...await head('owner'), origin: 'https://studio.example', 'content-type': 'application/json'}});
  const tried = await post(`projects/${id}/jobs`, {formats: ['landscape'], quality: 'preview', revision: 2, mediaConsent: true, maxMediaUsd: 1});
  assert.equal(tried.json.error.code, 'BAD_REQUEST');
});

test('MCP remote: tool answers and signed downloads hide money unless the subject is a configured administrator', async (t) => {
  const root = temp(t);
  const env = {DF_MCP_MODE: 'remote', DF_MCP_ISSUER: 'https://id.example', DF_MCP_RESOURCE_URL: 'https://mcp.example/mcp', DF_MCP_JWKS_URI: 'https://id.example/jwks',
    DF_MCP_TRUSTED_PROXY: '1', DF_MCP_ALLOWED_HOSTS: 'mcp.example', DF_MCP_TENANTS_DIR: root, DF_MCP_COST_ADMINS: 'operator'};
  const config = configureHttp(env);
  const tool = {name: 'job_list', description: '', annotations: {readOnlyHint: true}, inputSchema: {}, parse: (data) => ({success: true, data}), run: () => manifest};
  const port = await listen(t, createMcpHttpServer(config, {
    tools: [tool], contextFor: () => ({}), audit: () => {},
    verifier: async (token) => ({tenant: 'a', subject: tenantKey(env.DF_MCP_ISSUER, token), scopes: ['df:read'], costAdmin: true}),
  }));
  const call = async (who) => JSON.parse((await send(port, 'POST', '/mcp', {body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name: 'job_list'}}),
    headers: {host: 'mcp.example', authorization: `Bearer ${who}`, 'content-type': 'application/json', accept: 'application/json'}})).json.result.content[0].text);
  assert.deepEqual(await call('customer'), clean);
  assert.deepEqual(await call('operator'), manifest);

  const engine = createEngine({dir: path.join(root, 'a'), deps: {startWorker: () => {}}});
  const {id, job} = finished(engine);
  const signer = createSigner('test-only-link-secret-0123456789abcdef');
  const files = await listen(t, createMcpHttpServer(configureHttp({DF_MCP_PORT: '0'}), {tools: [], audit: () => {}, files: fileRoutes({signer, engineFor: () => engine})}));
  const download = async (extra) => {
    const {token} = signer.sign({op: 'get', tenant: 'a', subject: 's', projectId: id, jobId: job, name: 'manifest.json', ...extra});
    return (await send(files, 'GET', `/files/${token}`, {headers: {host: `127.0.0.1:${files}`}})).json;
  };
  assert.deepEqual(await download({}), clean);
  assert.deepEqual(await download({costAdmin: true}), manifest);
});

const app = await import('../mcp/serve-http.mjs').catch((error) => { if (error.code === 'ERR_MODULE_NOT_FOUND') return null; throw error; });

test('MCP remote app: an embedder engine must accept the required scan; credits are those of the token\'s tenant', {skip: !app && 'zod is not installed'}, async (t) => {
  const config = configureHttp({DF_MCP_MODE: 'remote', DF_MCP_ISSUER: 'https://id.example', DF_MCP_RESOURCE_URL: 'https://mcp.example/mcp', DF_MCP_JWKS_URI: 'https://id.example/jwks',
    DF_MCP_TRUSTED_PROXY: '1', DF_MCP_ALLOWED_HOSTS: 'mcp.example', DF_MCP_TENANTS_DIR: temp(t)});
  const run = async (engineFor) => {
    const port = await listen(t, app.createHttpApp(config, {engineFor, audit: () => {}, verifier: async () => ({tenant: 'tenant-a', subject: 's', scopes: ['df:read']}),
      credits: {consumption: async (tenant) => ({used: tenant === 'tenant-a' ? 3 : 0})}}));
    return (await send(port, 'POST', '/mcp', {body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name: 'credits_get', arguments: {}}}),
      headers: {host: 'mcp.example', authorization: 'Bearer x', 'content-type': 'application/json', accept: 'application/json'}}));
  };
  assert.deepEqual(JSON.parse((await run(() => ({requireScanning() {}}))).json.result.content[0].text), {used: 3});
  t.mock.method(console, 'error', () => {});
  assert.equal((await run(() => ({}))).status, 500);
});

test('per-render usage is hidden from customers like the project totals', () => {
  const byKind = {narration: {calls: 1, providers: {paid: 1}, estimatedUsd: 0.2}};
  assert.deepEqual(redactCosts({jobUsage: {basis: 'this render', byKind}, providerUsage: {byKind}, ok: true}), {ok: true});
});
