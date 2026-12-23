// A render's QA report is bound to its revision, settings, files and asset rights, and reads the same everywhere. No media.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createApiServer, configure} from '../api/server.mjs';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';
import {render} from '../engine/render/index.mjs';
import {runJob} from '../engine/worker.mjs';

// The MCP tools need zod; without it that case is left out, as in the other MCP tests.
const {TOOLS = []} = await import('../mcp/tools.mjs').catch((error) => { if (error.code === 'ERR_MODULE_NOT_FOUND') return {}; throw error; });

const fakes = {
  engineHash: () => 'engine', creditsFor: () => 'credits\n',
  ffmpeg: async (args) => { if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'joined'); return {stderr: ''}; },
  createRenderer: async () => ({
    picture: async ({output}) => writeFileSync(output, 'segment'), audio: async ({output}) => writeFileSync(output, 'sound'),
    still: async ({output}) => writeFileSync(output, 'still'), close: async () => {},
  }),
};

test('CLI, REST and MCP report the same bound QA, and say when it stops holding', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-jobqa-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const engine = createEngine({dir});
  const {id} = engine.createProject({name: 'p', brief: {formats: ['landscape']}});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 'a', type: 'title', duration: 2, props: {title: 'T'}}}], {baseRevision: 1});
  const job = engine.requestRender(id, {start: false});
  await assert.rejects(engine.getJobQa(id, job.id), {code: 'NOT_FOUND'});
  assert.equal((await runJob(engine.projectDir(id), job.id, {env: {}, render: (o) => render(o, fakes)})).state, 'done');

  const server = createApiServer(await configure({}), {engine});
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const cookie = (await fetch(`${base}/session`)).headers.get('set-cookie').split(';')[0];
  const rest = async () => (await fetch(`${base}/projects/${id}/jobs/${job.id}/qa`, {headers: {cookie}})).json();

  const found = await run(['qa', id, job.id], engine);
  assert.deepEqual([found.valid, found.current, found.revision, found.report.revision], [true, true, 2, 2]);
  assert.equal(found.report.revisionHash, engine.getProject(id).hash);
  assert.deepEqual([found.report.encoding.crf, found.report.output.landscape.fps, found.report.rights.ok, found.report.assets], [30, 30, true, []]);
  assert.ok(found.report.files.some((f) => f.name === 'video-landscape.mp4' && f.sha256));
  const tool = TOOLS.find((x) => x.name === 'job_qa');
  for (const other of [await rest(), ...(tool ? [await tool.run({projectId: id, jobId: job.id}, {engine})] : [])]) assert.deepEqual(other, found);

  engine.applyEdit(id, [{op: 'addScene', scene: {id: 'b', type: 'title', duration: 2, props: {title: 'U'}}}], {baseRevision: 2});
  writeFileSync(path.join(engine.projectDir(id), 'exports', job.id, 'video-landscape.mp4'), 'edited');
  const later = await rest();
  assert.deepEqual([later.current, later.valid, later.changed], [false, false, ['video-landscape.mp4']]);
});
