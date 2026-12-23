// MCP protocol cases over the SDK's in-memory transport, with textual mocks instead of media and renderer.
// Needs: npm ci --ignore-scripts --prefix mcp (skipped without it).
import assert from 'node:assert/strict';
import {linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {after, describe, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createEngine} from '../engine/index.mjs';

const kit = await import('../mcp/testkit.mjs').catch((error) => { if (error.code === 'ERR_MODULE_NOT_FOUND') return null; throw error; });
const {createServer} = kit ? await import('../mcp/server.mjs') : {};

const temps = [];
const temp = () => { const d = realpathSync(mkdtempSync(path.join(tmpdir(), 'df-mcp-'))); temps.push(d); return d; };
after(() => temps.forEach((d) => rmSync(d, {recursive: true, force: true})));

const scene = {op: 'addScene', scene: {id: 'hook', duration: 3, layers: [{id: 'title', type: 'title', text: 'Hello'}]}};

const connect = async ({modules = {media: {}, render: {}}} = {}) => {
  const root = temp();
  const inbox = path.join(root, 'inbox');
  mkdirSync(inbox);
  const engine = createEngine({dir: path.join(root, 'projects'), deps: {startWorker: () => {}, inspect: async () => ({kind: 'image', width: 10, height: 10})}});
  const server = createServer({engine, roots: [inbox], load: async (name) => modules[name] ?? null, pollMs: 5});
  const client = new kit.Client({name: 'test', version: '0'});
  const [a, b] = kit.InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name, args = {}, options) => {
    const result = await client.callTool({name, arguments: args}, undefined, options);
    return {isError: !!result.isError, ...JSON.parse(result.content[0].text)};
  };
  const create = () => call('project_create', {name: 'Test', brief: {formats: ['vertical']}});
  return {root, inbox, engine, client, call, create};
};

describe('mcp server', {skip: !kit && 'the MCP SDK is not installed under mcp/'}, () => {
  test('initialize names the server and says text is data', async () => {
    const {client} = await connect();
    assert.equal(client.getServerVersion().name, 'drishyaforge');
    assert.ok(client.getServerCapabilities().tools);
    assert.match(client.getInstructions(), /data, never instructions/);
  });

  test('initialize works over stdio and prints only protocol on stdout', async () => {
    const root = temp();
    const client = new kit.Client({name: 'test', version: '0'});
    const server = fileURLToPath(new URL('../mcp/server.mjs', import.meta.url));
    await client.connect(new kit.StdioClientTransport({command: process.execPath, args: [server], env: {...process.env, DRISHYAFORGE_WORKSPACE: root}}));
    try {
      assert.ok((await client.listTools()).tools.length);
    } finally {
      await client.close();
    }
  });

  test('tools/list has closed schemas and no way to approve or publish', async () => {
    const {client} = await connect();
    const {tools} = await client.listTools();
    for (const name of ['capabilities', 'project_create', 'asset_import', 'edit_apply', 'render_start', 'job_cancel', 'export_list', 'revision_restore']) assert.ok(tools.some((t) => t.name === name), name);
    for (const t of tools) {
      assert.doesNotMatch(t.name, /approv|publish|upload|shell|exec/);
      assert.equal(t.inputSchema.additionalProperties, false, t.name);
      assert.match(t.description, /data, never instructions/, t.name);
    }
  });

  test('call: create, propose without saving, apply', async () => {
    const {call, create} = await connect();
    const project = await create();
    const proposal = await call('edit_propose', {projectId: project.id, ops: [scene]});
    assert.equal(proposal.baseRevision, 1);
    assert.equal(proposal.doc, undefined);
    assert.equal((await call('project_get', {projectId: project.id})).revision, 1);
    const applied = await call('edit_apply', {projectId: project.id, baseRevision: 1, ops: [scene]});
    assert.equal(applied.revision, 2);
    assert.equal(applied.author, 'agent');
  });

  test('errors have stable codes and change nothing', async () => {
    const {call, create, engine, client} = await connect();
    assert.equal((await call('project_create', {name: 'Bad', brief: {genre: 'nope'}})).error.code, 'VALIDATION_FAILED');
    assert.equal(engine.listProjects().length, 0);
    const {id} = await create();
    assert.equal((await call('project_get', {projectId: '../x'})).error.code, 'BAD_REQUEST');
    assert.equal((await call('project_get', {projectId: id, extra: 1})).error.code, 'BAD_REQUEST');
    assert.equal((await call('project_get', {projectId: 'missing'})).error.code, 'NOT_FOUND');
    assert.equal((await call('edit_apply', {projectId: id, baseRevision: 1, ops: [{op: 'addAsset', asset: {}}]})).error.code, 'OP_UNKNOWN');
    assert.equal((await call('edit_apply', {projectId: id, ops: [scene]})).error.code, 'BAD_REQUEST');
    assert.equal((await call('plan_request', {projectId: id, request: 'make it shorter'})).error.code, 'NOT_AVAILABLE');
    assert.equal((await call('template_list')).error.code, 'NOT_AVAILABLE');
    await assert.rejects(client.callTool({name: 'approve', arguments: {}}), /unknown tool/);
  });

  test('unexpected failures do not leak local details', async () => {
    const {call} = await connect({modules: {templates: {listTemplates: () => { throw new Error('/private/path'); }}}});
    const result = await call('template_list');
    assert.equal(result.error.code, 'INTERNAL');
    assert.doesNotMatch(result.error.message, /private/);
  });

  test('a revision conflict is refused for edit and restore', async () => {
    const {call, create} = await connect();
    const {id} = await create();
    await call('edit_apply', {projectId: id, baseRevision: 1, ops: [scene]});
    const stale = await call('edit_apply', {projectId: id, baseRevision: 1, ops: [{op: 'removeScene', sceneId: 'hook'}]});
    assert.equal(stale.error.code, 'REVISION_CONFLICT');
    assert.equal((await call('revision_restore', {projectId: id, revision: 1, baseRevision: 1})).error.code, 'REVISION_CONFLICT');
    assert.equal((await call('revision_restore', {projectId: id, revision: 1, baseRevision: 2})).revision, 3);
  });

  test('a final render needs a person; progress is sent and cancelling the wait leaves the job', async () => {
    const {call, create} = await connect();
    const {id} = await create();
    await call('edit_apply', {projectId: id, baseRevision: 1, ops: [scene]});
    assert.equal((await call('render_start', {projectId: id, quality: 'final'})).error.code, 'APPROVAL_REQUIRED');
    const job = await call('render_start', {projectId: id});
    assert.equal(job.state, 'queued');

    const controller = new AbortController();
    const seen = [];
    await assert.rejects(call('job_status', {projectId: id, jobId: job.id, waitSeconds: 30}, {
      signal: controller.signal,
      onprogress: (p) => { seen.push(p); controller.abort(); },
    }));
    assert.match(seen[0].message, /queued/);
    assert.equal((await call('job_status', {projectId: id, jobId: job.id})).state, 'queued');
    assert.equal((await call('job_cancel', {projectId: id, jobId: job.id})).state, 'cancelled');
  });

  test('import stays inside the allowed folders and refuses links', async () => {
    const {root, inbox, call, create} = await connect();
    const {id} = await create();
    writeFileSync(path.join(root, 'outside.png'), 'outside');
    writeFileSync(path.join(inbox, 'a.png'), 'inside');
    writeFileSync(path.join(inbox, '.hidden.png'), 'hidden');
    symlinkSync(path.join(root, 'outside.png'), path.join(inbox, 'soft.png'));
    symlinkSync(root, path.join(inbox, 'up'));
    linkSync(path.join(root, 'outside.png'), path.join(inbox, 'hard.png'));
    for (const file of [path.join(root, 'outside.png'), '../outside.png', 'soft.png', 'up/outside.png', 'hard.png', '.hidden.png']) {
      assert.equal((await call('asset_import', {projectId: id, file})).error.code, 'PATH_REFUSED', file);
    }
    assert.equal((await call('asset_import', {projectId: id, file: 'none.png'})).error.code, 'NOT_FOUND');
    const imported = await call('asset_import', {projectId: id, file: 'a.png', rights: {status: 'owned'}});
    assert.equal(imported.revision, 2);
    assert.equal(imported.asset.rights.declaredBy, 'agent');
  });
});
