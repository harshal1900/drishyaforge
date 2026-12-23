// Render places shared between workers, free disk and storage quotas, through the engine and remote tenants. No media.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {createEngine} from '../engine/index.mjs';
import {cancelJob} from '../engine/jobs.mjs';
import {limitsFromEnv, REMOTE_LIMITS, renderSlot} from '../engine/limits.mjs';
import {render} from '../engine/render/index.mjs';
import {emptyDocument} from '../engine/schema.mjs';
import {runJob} from '../engine/worker.mjs';
import {tenantEngines} from '../mcp/remote-tools.mjs';

const temps = [];
const temp = () => { const d = mkdtempSync(path.join(tmpdir(), 'df-limits-')); temps.push(d); return d; };
after(() => temps.forEach((d) => rmSync(d, {recursive: true, force: true})));

const project = (engine) => {
  const {id} = engine.createProject({name: 'p', brief: {formats: ['landscape']}});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 'a', type: 'title', duration: 2, props: {title: 'T'}}}], {baseRevision: 1});
  return id;
};
const source = (bytes) => { const file = path.join(temp(), 'a.png'); writeFileSync(file, Buffer.alloc(bytes, 1)); return file; };
const inspect = async () => ({kind: 'image', width: 2, height: 2});

test('only so many workers render at once, and a waiting one can be cancelled', async () => {
  const engine = createEngine({dir: temp(), limits: {maxRenders: 1}});
  const id = project(engine), dir = engine.projectDir(id), env = {DRISHYAFORGE_SLOTS_DIR: temp()};
  const [a, b, c] = [1, 2, 3].map(() => engine.requestRender(id, {start: false}).id);
  let running = 0, most = 0, finish;
  const held = new Promise((resolve) => { finish = resolve; });
  const work = async () => { most = Math.max(most, ++running); await held; running--; return []; };
  const first = runJob(dir, a, {env, render: work}), second = runJob(dir, b, {env, render: work}), third = runJob(dir, c, {env, render: work});
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(running, 1);
  const waiting = [b, c].filter((j) => engine.getJob(id, j).state === 'queued');
  assert.equal(waiting.length, 2);
  cancelJob(dir, c);
  finish();
  assert.deepEqual((await Promise.all([first, second, third])).map((j) => j.state), ['done', 'done', 'cancelled']);
  assert.equal(most, 1);
  // The place is free again.
  const release = await renderSlot({count: 1, dir: env.DRISHYAFORGE_SLOTS_DIR});
  assert.equal(typeof release, 'function');
  release();
});

test('a render stops before it starts on a full disk', async () => {
  const dir = temp(), doc = {...emptyDocument(), timeline: {fps: 25, scenes: [{id: 'a', duration: 1, layers: []}]}};
  await assert.rejects(render({projectDir: dir, doc, formats: ['landscape'], outDir: path.join(dir, 'out')}, {freeBytes: () => 1024, ffmpeg: async () => {}}), {code: 'DISK_FULL'});
});

test('project and tenant quotas refuse uploads, copies and renders', async () => {
  const perProject = createEngine({dir: temp(), limits: {projectBytes: 20_000}, deps: {inspect}});
  const id = project(perProject);
  await assert.rejects(perProject.importAsset(id, source(30_000)), {code: 'QUOTA_EXCEEDED'});
  await perProject.importAsset(id, source(100));
  mkdirSync(path.join(perProject.projectDir(id), 'exports'));
  writeFileSync(path.join(perProject.projectDir(id), 'exports', 'big'), Buffer.alloc(20_000));
  assert.throws(() => perProject.requestRender(id, {start: false}), {code: 'QUOTA_EXCEEDED'});

  const perTenant = createEngine({dir: temp(), limits: {tenantBytes: 30_000}, deps: {inspect}});
  const one = project(perTenant), two = project(perTenant);
  await perTenant.importAsset(one, source(18_000));
  await assert.rejects(perTenant.importAsset(two, source(18_000)), {code: 'QUOTA_EXCEEDED'});
  assert.throws(() => perTenant.duplicateProject(one), {code: 'QUOTA_EXCEEDED'});

  const full = createEngine({dir: temp(), limits: {}, deps: {inspect, freeBytes: () => 10}});
  await assert.rejects(full.importAsset(project(full), source(100)), {code: 'DISK_FULL'});
});

test('remote tenants have limits unless the operator changes them', () => {
  assert.deepEqual(limitsFromEnv({}, REMOTE_LIMITS), REMOTE_LIMITS);
  assert.equal(limitsFromEnv({DRISHYAFORGE_MAX_RENDERS: '0'}, REMOTE_LIMITS).maxRenders, undefined);
  assert.equal(limitsFromEnv({DRISHYAFORGE_TENANT_QUOTA_BYTES: 'lots'}, REMOTE_LIMITS).tenantBytes, REMOTE_LIMITS.tenantBytes);
  const engine = tenantEngines(temp())('tenant-a');
  const id = project(engine);
  assert.equal(engine.getJob(id, engine.requestRender(id, {start: false}).id).maxRenders, REMOTE_LIMITS.maxRenders);
});
