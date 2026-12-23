// MCP over Streamable HTTP on loopback: transport rules, token checks and tenant isolation. Keys are generated here,
// the key set is injected, and no media exists. The last block uses the real tools when zod is installed.
import assert from 'node:assert/strict';
import {generateKeyPairSync, sign} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {request} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createEngine} from '../engine/index.mjs';
import {createVerifier} from '../mcp/auth.mjs';
import {configureHttp, createMcpHttpServer} from '../mcp/http.mjs';
import {cleaner, REMOTE_TOOLS, remoteTools} from '../mcp/remote-tools.mjs';

const ISSUER = 'https://id.example';
const RESOURCE = 'https://video.example/mcp';
const pair = generateKeyPairSync('rsa', {modulusLength: 2048});
const jwks = {keys: [{...pair.publicKey.export({format: 'jwk'}), kid: 'k1', use: 'sig'}]};
const fetchKeys = async () => jwks;
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = (claims = {}, header = {}) => {
  const input = `${b64({alg: 'RS256', kid: 'k1', ...header})}.${b64({iss: ISSUER, aud: RESOURCE, sub: 'alice', scope: 'df:read df:write', exp: Math.floor(Date.now() / 1000) + 600, ...claims})}`;
  return `${input}.${sign('sha256', Buffer.from(input), pair.privateKey).toString('base64url')}`;
};

const tool = (name, run, readOnly = false) => ({name, description: name, annotations: {readOnlyHint: readOnly}, inputSchema: {type: 'object'}, parse: (data) => ({success: true, data}), run});
const mockTools = [
  tool('project_create', ({name}, {engine}) => engine.createProject({name})),
  tool('project_list', (_, {engine}) => ({projects: engine.listProjects(), dir: '/srv/secret', file: 'x'}), true),
  tool('job_status', (_, {signal}) => new Promise((resolve) => signal.addEventListener('abort', () => resolve({aborted: true}))), true),
];

const remoteEnv = {
  DF_MCP_MODE: 'remote', DF_MCP_PORT: '0', DF_MCP_ISSUER: ISSUER, DF_MCP_RESOURCE_URL: RESOURCE, DF_MCP_JWKS_URI: `${ISSUER}/jwks`,
  DF_MCP_TRUSTED_PROXY: '1', DF_MCP_ALLOWED_HOSTS: 'video.example', DF_MCP_TENANTS_DIR: '/unused', DF_MCP_ALLOWED_ORIGINS: 'https://app.example',
};

const send = (port, {method = 'POST', url = '/mcp', headers = {}, body} = {}) => new Promise((resolve, reject) => {
  const req = request({host: '127.0.0.1', port, method, path: url, headers, agent: false}, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      resolve({status: res.statusCode, headers: res.headers, text, json: text.startsWith('{') ? JSON.parse(text) : undefined});
    });
  });
  req.on('error', reject);
  req.end(body);
});

const listen = async (t, server) => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return server.address().port;
};

const serve = async (t, {env = remoteEnv, tools = mockTools, ...options} = {}) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-mcph-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const config = configureHttp(env);
  const engines = new Map();
  const audit = [];
  const port = await listen(t, createMcpHttpServer(config, {
    tools, fetchKeys, audit: (e) => audit.push(e), clean: config.mode === 'remote' ? cleaner([root]) : undefined,
    contextFor: ({tenant}, {signal}) => {
      if (!engines.has(tenant)) engines.set(tenant, createEngine({dir: path.join(root, tenant), deps: {startWorker: () => {}}}));
      return {engine: engines.get(tenant), signal};
    },
    ...options,
  }));
  const host = config.mode === 'remote' ? 'video.example' : `127.0.0.1:${port}`;
  const rpc = (message, {bearer, headers = {}, ...rest} = {}) => send(port, {
    body: typeof message === 'string' ? message : JSON.stringify(message),
    headers: {host, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(bearer ? {authorization: `Bearer ${bearer}`} : {}), ...headers}, ...rest,
  });
  const call = (name, args = {}, options) => rpc({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name, arguments: args}}, options);
  const value = (response) => JSON.parse(response.json.result.content[0].text);
  return {port, host, rpc, call, value, audit, root};
};

const init = {jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-06-18'}};

test('remote mode refuses to start without every safeguard', () => {
  assert.equal(configureHttp(remoteEnv).mode, 'remote');
  for (const name of ['DF_MCP_ISSUER', 'DF_MCP_RESOURCE_URL', 'DF_MCP_JWKS_URI', 'DF_MCP_TRUSTED_PROXY', 'DF_MCP_ALLOWED_HOSTS', 'DF_MCP_TENANTS_DIR']) {
    assert.throws(() => configureHttp({...remoteEnv, [name]: ''}), /refusing to start/, name);
  }
  assert.throws(() => configureHttp({...remoteEnv, DF_MCP_ISSUER: 'http://id.example'}), /https/);
  assert.throws(() => configureHttp({...remoteEnv, DF_MCP_ALLOWED_ORIGINS: '*'}), /refused/);
  assert.throws(() => configureHttp({DF_MCP_HOST: '0.0.0.0'}), /only listens/);
  assert.throws(() => configureHttp({DF_MCP_MODE: 'public'}), /local or remote/);
});

test('local mode: negotiation, notifications, methods, hosts, origins and bodies', async (t) => {
  const web = await serve(t, {env: {DF_MCP_PORT: '0', DF_MCP_MAX_BODY_KB: '1'}});
  assert.equal((await web.rpc(init)).json.result.protocolVersion, '2025-06-18');
  assert.equal((await web.rpc({...init, params: {protocolVersion: '1999-01-01'}})).json.result.protocolVersion, '2025-11-25');
  assert.equal((await web.rpc({jsonrpc: '2.0', method: 'notifications/initialized'})).status, 202);
  assert.equal((await web.rpc({jsonrpc: '2.0', id: 2, method: 'tools/list'})).json.result.tools.length, mockTools.length);
  assert.equal((await web.rpc({jsonrpc: '2.0', id: 3, method: 'resources/list'})).json.error.code, -32601);
  for (const method of ['GET', 'DELETE']) assert.equal((await web.rpc('', {method})).status, 405);
  assert.equal((await web.rpc(init, {headers: {host: 'attacker.example'}})).status, 421);
  assert.equal((await web.rpc(init, {headers: {origin: 'https://attacker.example'}})).status, 403);
  assert.equal((await web.rpc(init, {headers: {'content-type': 'text/plain'}})).status, 415);
  assert.equal((await web.rpc(init, {headers: {accept: 'text/html'}})).status, 406);
  assert.equal((await web.rpc(init, {headers: {'mcp-protocol-version': '1999-01-01'}})).status, 400);
  assert.equal((await web.rpc('{', {})).json.error.code, -32700);
  assert.equal((await web.rpc([init])).json.error.code, -32600);
  assert.equal((await web.rpc(JSON.stringify({...init, pad: 'x'.repeat(4000)}))).status, 413);
  assert.equal((await web.rpc(init, {url: '/.well-known/oauth-protected-resource'})).status, 404);
});

test('remote mode needs a good token and publishes its metadata', async (t) => {
  const web = await serve(t);
  const none = await web.rpc(init);
  assert.equal(none.status, 401);
  assert.match(none.headers['www-authenticate'], /resource_metadata="https:\/\/video\.example\/\.well-known\/oauth-protected-resource\/mcp"/);
  const metadata = await web.rpc('', {method: 'GET', url: '/.well-known/oauth-protected-resource/mcp'});
  assert.equal(metadata.json.resource, RESOURCE);
  assert.deepEqual(metadata.json.authorization_servers, [ISSUER]);

  const [head, claims] = token().split('.');
  const bad = [
    token({exp: 1}), token({iss: 'https://other.example'}), token({aud: 'https://other.example/mcp'}), token({nbf: Date.now()}), token({sub: undefined}),
    token({}, {alg: 'none'}), token({}, {alg: 'HS256'}), token({}, {kid: 'k2'}), `${head}.${claims}.`, `${head}.${b64({sub: 'mallory'})}.${token().split('.')[2]}`, 'nonsense',
  ];
  for (const bearer of bad) assert.equal((await web.rpc(init, {bearer})).status, 401, bearer.slice(0, 40));
  assert.equal((await web.rpc(init, {bearer: token()})).status, 200);
  assert.equal((await web.rpc(init, {bearer: token(), headers: {origin: 'https://app.example'}})).status, 200);
});

test('scopes limit what is listed and called, and tenants see only their own projects', async (t) => {
  const web = await serve(t);
  const reader = token({scope: 'df:read'});
  const listed = await web.rpc({jsonrpc: '2.0', id: 1, method: 'tools/list'}, {bearer: reader});
  assert.deepEqual(listed.json.result.tools.map((x) => x.name), ['project_list', 'job_status']);
  const refused = await web.call('project_create', {name: 'x'}, {bearer: reader});
  assert.equal(refused.status, 403);
  assert.match(refused.headers['www-authenticate'], /insufficient_scope", scope="df:write"/);

  await web.call('project_create', {name: 'Alice only'}, {bearer: token()});
  const mine = web.value(await web.call('project_list', {}, {bearer: token()}));
  assert.equal(mine.projects.length, 1);
  assert.equal(mine.dir, undefined);
  assert.equal(mine.file, undefined);
  assert.equal(web.value(await web.call('project_list', {}, {bearer: token({sub: 'bob'})})).projects.length, 0);
  assert.ok(web.audit.some((e) => e.action === 'project_create' && e.outcome === 'ok'));
});

test('rate and concurrency limits, and cancelling a waiting call', async (t) => {
  const web = await serve(t, {env: {...remoteEnv, DF_MCP_TENANT_CONCURRENCY: '1', DF_MCP_RATE_PER_MINUTE: '5'}});
  const bearer = token();
  const waiting = web.rpc({jsonrpc: '2.0', id: 'wait', method: 'tools/call', params: {name: 'job_status'}}, {bearer});
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal((await web.call('project_list', {}, {bearer})).status, 429);
  assert.equal((await web.rpc({jsonrpc: '2.0', method: 'notifications/cancelled', params: {requestId: 'wait'}}, {bearer: token({sub: 'bob'})})).status, 202);
  assert.equal((await web.rpc({jsonrpc: '2.0', method: 'notifications/cancelled', params: {requestId: 'wait'}}, {bearer})).status, 202);
  assert.deepEqual(web.value(await waiting), {aborted: true});
  const codes = [];
  for (let i = 0; i < 5; i += 1) codes.push((await web.rpc(init, {bearer})).status);
  assert.ok(codes.includes(429), String(codes));
});

test('the key set is refetched for an unknown key at most once a minute', async () => {
  let calls = 0;
  let time = Date.now();
  const verify = createVerifier({issuer: ISSUER, audience: RESOURCE, jwksUri: 'https://id.example/jwks', now: () => time, fetchKeys: async () => { calls += 1; return jwks; }});
  await verify(token());
  for (let i = 0; i < 3; i += 1) await assert.rejects(verify(token({}, {kid: 'other'})), /unknown/);
  assert.equal(calls, 1);
  time += 61_000;
  await assert.rejects(verify(token({}, {kid: 'other'})), /unknown/);
  assert.equal(calls, 2);
});

const app = await import('../mcp/serve-http.mjs').catch((error) => { if (error.code === 'ERR_MODULE_NOT_FOUND') return null; throw error; });

test('the real tools: same definitions locally, an allowlist remotely', {skip: !app && 'zod is not installed'}, async (t) => {
  const {TOOLS} = await import('../mcp/tools.mjs');
  const root = mkdtempSync(path.join(tmpdir(), 'df-mcpa-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const config = configureHttp({...remoteEnv, DF_MCP_TENANTS_DIR: root});
  const port = await listen(t, app.createHttpApp(config, {fetchKeys, load: async (name) => (name === 'render' ? {} : null), audit: () => {}}));
  const rpc = async (method, params) => (await send(port, {
    body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
    headers: {host: 'video.example', 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${token({scope: 'df:read df:write df:render'})}`},
  })).json.result;
  const call = async (name, args) => JSON.parse((await rpc('tools/call', {name, arguments: args})).content[0].text);

  const {tools} = await rpc('tools/list');
  assert.ok(REMOTE_TOOLS.every((name) => tools.some((x) => x.name === name)));
  for (const name of ['asset_import', 'media_generate', 'plan_request', 'provider_status']) assert.ok(!tools.some((x) => x.name === name), name);
  assert.ok(!tools.some((x) => /approv|publish|shell|exec/.test(x.name)));
  const capabilities = await call('capabilities', {});
  assert.equal(capabilities.importRoots, undefined);
  const project = await call('project_create', {name: 'Remote'});
  assert.equal(project.revision, 1);
  assert.ok(!JSON.stringify(await call('project_get', {projectId: project.id})).includes(root));
  const upload = await call('upload_url_create', {projectId: project.id, name: '../x.mp4', rights: {status: 'owned'}});
  assert.match(upload.url, /^https:\/\/video\.example\/uploads\/[\w.-]+$/);
  assert.equal((await call('download_url_create', {projectId: project.id, jobId: 'nope', name: 'a.mp4'})).error.code, 'NOT_FOUND');
  assert.deepEqual((await call('export_list', {projectId: project.id})).exports, []);
  assert.equal(remoteTools(TOOLS.map((x) => ({...x}))).length, REMOTE_TOOLS.length);
});
