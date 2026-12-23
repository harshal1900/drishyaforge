// Signed file links and the audit log. Files are short text mocks; nothing leaves loopback.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {request} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createAudit} from '../api/audit.mjs';
import {createSigner} from '../api/signed.mjs';
import {createEngine} from '../engine/index.mjs';
import {updateJob} from '../engine/jobs.mjs';
import {fileRoutes} from '../mcp/file-routes.mjs';
import {configureHttp, createMcpHttpServer} from '../mcp/http.mjs';

const MOCK_SIGNING_INPUT = 'test-only-link-secret-0123456789abcdef';

test('a link is bound to its operation, content and time, and can be spent once', () => {
  let time = 1_000_000;
  const signer = createSigner(MOCK_SIGNING_INPUT, {now: () => time});
  const {token} = signer.sign({op: 'get', tenant: 't'}, 60);
  assert.equal(signer.verify(token, 'get').tenant, 't');
  assert.equal(signer.verify(token, 'put'), null);
  const [text, mac] = token.split('.');
  const forged = Buffer.from(JSON.stringify({...JSON.parse(Buffer.from(text, 'base64url')), tenant: 'other'})).toString('base64url');
  assert.equal(signer.verify(`${forged}.${mac}`, 'get'), null);
  assert.equal(createSigner(`${MOCK_SIGNING_INPUT}x`).verify(token, 'get'), null);
  const claims = signer.verify(token, 'get');
  assert.ok(signer.spend(claims));
  assert.ok(!signer.spend(claims));
  time += 61_000;
  assert.equal(signer.verify(token, 'get'), null);
  assert.ok(signer.sign({op: 'get'}, 1e9).expiresAt <= new Date(time + 900_000).toISOString());
  assert.throws(() => createSigner('short'), /32 bytes/);
});

test('the audit log writes only named, redacted fields', () => {
  const lines = [];
  const audit = createAudit({write: (l) => lines.push(l)});
  audit({action: 'x', outcome: 'error', reason: `Bearer abc.def at /home/someone/private/file ${'a'.repeat(20)}.${'b'.repeat(20)}`, body: 'secret project text', authorization: 'Bearer zzz'});
  const entry = JSON.parse(lines[0]);
  assert.deepEqual(Object.keys(entry), ['at', 'action', 'outcome', 'reason']);
  assert.doesNotMatch(lines[0], /someone|abc\.def|aaaa|secret project/);
});

test('download and upload links reach one tenant\'s file and nothing else', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-links-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const engineFor = (tenant) => createEngine({dir: path.join(root, tenant), deps: {startWorker: () => {}, inspect: async () => ({kind: 'video', duration: 5, width: 10, height: 10})}});
  const engine = engineFor('a');
  const {id} = engine.createProject({name: 'Demo'});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 's1', duration: 3, layers: [{id: 'l', type: 'title', text: 'Hi'}]}}], {baseRevision: 1});
  const job = engine.requestRender(id, {start: false});
  const out = path.join(engine.projectDir(id), 'exports', job.id);
  mkdirSync(out, {recursive: true});
  writeFileSync(path.join(out, 'preview.mp4'), 'mock video');
  updateJob(engine.projectDir(id), job.id, {state: 'done', artifacts: [{name: 'preview.mp4', kind: 'video', bytes: 10}]});

  const signer = createSigner(MOCK_SIGNING_INPUT);
  const lines = [];
  const audit = createAudit({write: (l) => lines.push(l)});
  const server = createMcpHttpServer(configureHttp({DF_MCP_PORT: '0'}), {tools: [], audit, files: fileRoutes({signer, engineFor, audit})});
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const port = server.address().port;
  const send = (method, url, body) => new Promise((resolve, reject) => {
    const req = request({host: '127.0.0.1', port, method, path: url, agent: false}, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8')}));
    });
    req.on('error', reject);
    req.end(body);
  });
  const link = (claims, route = 'files') => `/${route}/${signer.sign({subject: 'u', projectId: id, ...claims}).token}`;

  const good = await send('GET', link({op: 'get', tenant: 'a', jobId: job.id, name: 'preview.mp4'}));
  assert.equal(good.status, 200, good.text);
  assert.equal(good.text, 'mock video');
  assert.match(good.headers['content-disposition'], /^attachment/);
  assert.equal((await send('GET', link({op: 'get', tenant: 'b', jobId: job.id, name: 'preview.mp4'}))).status, 404);
  assert.equal((await send('GET', link({op: 'get', tenant: 'a', jobId: job.id, name: '../../meta.json'}))).status, 404);
  assert.equal((await send('GET', `${link({op: 'get', tenant: 'a'})}x`)).status, 403);

  const put = {op: 'put', tenant: 'a', name: '../../clip.mp4', rights: {status: 'owned'}, maxBytes: 16};
  assert.equal((await send('PUT', link(put, 'uploads'), Buffer.alloc(64))).status, 413);
  const once = link(put, 'uploads');
  const stored = await send('PUT', once, '0123456789');
  assert.equal(stored.status, 200, stored.text);
  assert.equal(JSON.parse(stored.text).asset.name, 'clip.mp4');
  assert.equal(JSON.parse(stored.text).asset.file, undefined);
  assert.equal((await send('PUT', once, '0123456789')).status, 403);
  assert.equal((await send('PUT', link({...put, name: 'page.html'}, 'uploads'), 'x')).status, 400);
  assert.equal((await send('GET', link(put, 'uploads'))).status, 405);
  assert.ok(lines.length && !lines.join('').includes(once.slice(9)) && !lines.join('').includes(root));
});
