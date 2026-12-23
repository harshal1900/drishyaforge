// The JavaScript REST client: one method per server route, and the session rules against a real loopback server.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {ROUTES} from '../api/api.mjs';
import {ApiError, createClient, OPERATIONS} from '../api/client.mjs';
import {configure, createApiServer} from '../api/server.mjs';
import {createEngine} from '../engine/index.mjs';

test('every REST route has a client method and every method has a route', () => {
  const concrete = (template) => template.replace(':n', '3').replace(':file', 'manifest.json').replace(/:\w+/g, 'abc');
  const used = new Set();
  for (const [name, [method, template]] of Object.entries(OPERATIONS)) {
    const route = ROUTES.find((r) => r.method === method && r.pattern.test(`/api/v1/${concrete(template)}`));
    assert.ok(route, `${name}: the server has no ${method} ${template}`);
    used.add(route);
  }
  assert.deepEqual(ROUTES.filter((r) => !used.has(r)).map((r) => `${r.method} ${r.pattern.source}`), []);
});

const serve = async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-client-'));
  const none = async () => null;
  const engine = createEngine({dir: path.join(root, 'projects'), deps: {startWorker: () => {}, inspect: async () => ({kind: 'video', duration: 5, width: 1920, height: 1080})}});
  const modules = {brain: none, templates: none, audio: none, assets: none, renderer: () => true, probe: () => true};
  const listen = async (port) => {
    const server = createApiServer(await configure({DF_PORT: '0'}), {engine, modules});
    await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
    return server;
  };
  let server = await listen(0);
  const {port} = server.address();
  const close = () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
  t.after(async () => { await close(); rmSync(root, {recursive: true, force: true}); });
  return {baseUrl: `http://127.0.0.1:${port}`, restart: async () => { await close(); server = await listen(port); }};
};

test('the client signs in, edits, uploads, downloads and reports the server errors', async (t) => {
  const {baseUrl, restart} = await serve(t);
  const df = createClient({baseUrl});
  const created = await df.createProject({name: 'Demo'});
  assert.equal((await df.getProject(created.id)).id, created.id);
  assert.ok((await df.listProjects()).some((p) => p.id === created.id));

  const scene = {id: 's1', duration: 4, layers: [{id: 'l1', type: 'title', text: 'Hello'}], narration: [{id: 'n1', text: 'Hello there'}]};
  const proposed = await df.propose(created.id, {ops: [{op: 'addScene', scene}]});
  assert.ok(proposed.changes.length);
  const applied = await df.applyEdits(created.id, {ops: [{op: 'addScene', scene}], baseRevision: created.revision});
  assert.ok(applied.revision > created.revision);
  await assert.rejects(df.applyEdits(created.id, {ops: [], baseRevision: created.revision}), (error) => error instanceof ApiError && error.status === 409 && error.code === 'REVISION_CONFLICT');

  assert.equal((await df.getRevision(created.id, applied.revision)).revision, applied.revision);
  const captions = await df.exportFile(created.id, 'captions.srt', {revision: applied.revision});
  assert.match(await captions.text(), /Hello there/);

  const uploaded = await df.uploadAsset(created.id, {name: 'clip.mp4', data: Buffer.from('mock video'), type: 'video/mp4', rights: {status: 'owned'}});
  assert.equal((await (await df.assetContent(created.id, uploaded.asset.id)).text()), 'mock video');

  // A restarted server has a new key: the client signs in again by itself.
  await restart();
  assert.equal((await df.getProject(created.id)).id, created.id);
  assert.equal((await df.createProject({name: 'Second'})).name, 'Second');
});

test('approval needs the caller to confirm, and path values are escaped', async (t) => {
  const {baseUrl} = await serve(t);
  const df = createClient({baseUrl});
  const created = await df.createProject({name: 'Demo'});
  await assert.rejects(df.approve(created.id, {kind: 'preview', revision: created.revision, hash: created.hash, confirm: false}), {code: 'BAD_REQUEST'});
  await assert.rejects(df.getProject('../session'), (error) => error.status === 400 || error.status === 404);
  await assert.rejects(df.getProject(), TypeError);
});
