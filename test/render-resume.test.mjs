// A stopped render is resumed the same way from the CLI, REST and MCP, and is checked again each time. No media.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {createApiServer, configure} from '../api/server.mjs';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';
import {updateJob} from '../engine/jobs.mjs';

// The MCP tools need zod; without it those cases are left out, as in the other MCP tests.
const {TOOLS = []} = await import('../mcp/tools.mjs').catch((error) => { if (error.code === 'ERR_MODULE_NOT_FOUND') return {}; throw error; });
const temps = [];
const temp = () => { const d = mkdtempSync(path.join(tmpdir(), 'df-resume-')); temps.push(d); return d; };
after(() => temps.forEach((d) => rmSync(d, {recursive: true, force: true})));

const setup = () => {
  const started = [];
  const engine = createEngine({dir: temp(), deps: {startWorker: (dir, jobId) => started.push(jobId)}});
  const {id} = engine.createProject({name: 'p', brief: {formats: ['landscape']}});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 'a', type: 'title', duration: 2, props: {title: 'T'}}}], {baseRevision: 1});
  const stopped = (options) => {
    const job = engine.requestRender(id, {start: false, ...options});
    updateJob(engine.projectDir(id), job.id, {state: 'failed'});
    return job.id;
  };
  return {engine, id, started, stopped};
};
const retryTool = TOOLS.find((t) => t.name === 'job_retry');
const viaMcp = (engine, id, jobId) => retryTool.run({projectId: id, jobId}, {engine, load: async () => ({render: () => {}}), signal: new AbortController().signal});

const web = async (t, engine) => {
  const server = createApiServer(await configure({}), {engine, modules: {renderer: () => true}});
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const session = await fetch(`${base}/api/v1/session`);
  const cookie = session.headers.get('set-cookie').split(';')[0];
  const {csrf} = await session.json();
  return async (url, payload) => (await fetch(base + url, {method: 'POST', headers: {cookie, origin: base, 'x-df-csrf': csrf, 'content-type': 'application/json'}, body: JSON.stringify(payload)})).json();
};

test('CLI, REST and MCP resume the stopped job, and old consent is not carried over', async (t) => {
  const {engine, id, started, stopped} = setup();
  const post = await web(t, engine);
  const surfaces = {
    cli: (jobId) => run(['retry', id, jobId], engine),
    ...(retryTool ? {mcp: (jobId) => viaMcp(engine, id, jobId)} : {}),
    rest: (jobId) => post(`/api/v1/projects/${id}/jobs/${jobId}/retry`, {}),
  };
  for (const [name, retry] of Object.entries(surfaces)) {
    const first = stopped({media: {consent: true, maxUsd: 5}});
    const next = await retry(first);
    assert.equal(next.resumedFrom, first, name);
    assert.equal(engine.getJob(id, next.id).media, undefined, name);
    assert.ok(started.includes(next.id), name);
    updateJob(engine.projectDir(id), next.id, {state: 'cancelled'});
  }
  const fresh = await post(`/api/v1/projects/${id}/jobs/${stopped()}/retry`, {mediaConsent: true, maxMediaUsd: 1});
  assert.deepEqual(engine.getJob(id, fresh.id).media, {consent: true, maxUsd: 1});
});

test('a final render is not resumed once its approval is gone', async (t) => {
  const {engine, id, stopped} = setup();
  engine.approve(id, {revision: 2, kind: 'preview', by: 'a person'});
  const first = stopped({quality: 'final'});
  rmSync(path.join(engine.projectDir(id), 'approvals.json'));
  await assert.rejects(async () => run(['retry', id, first], engine), {code: 'APPROVAL_REQUIRED'});
  const refused = await (await web(t, engine))(`/api/v1/projects/${id}/jobs/${first}/retry`, {});
  assert.equal(refused.error.code, 'APPROVAL_REQUIRED');
});
