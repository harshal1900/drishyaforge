// Video generation and motion against a fake ComfyUI server on this computer. It checks what it is sent; no model,
// video or outside service is involved, so nothing here is runtime verification of a real server.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {providerRoutes} from '../api/providers.mjs';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';
import {motionProvider, placeMotion} from '../engine/motion-plan.mjs';
import {comfyui, fillWorkflow} from '../engine/providers/comfyui.mjs';
import {generatorFromEnv, registerVideoProvider} from '../engine/providers/generators.mjs';
import {createMediaService, projectMedia} from '../engine/providers/index.mjs';
import {emptyDocument} from '../engine/schema.mjs';
import {applyOps} from '../engine/ops.mjs';
import {planVariant} from '../engine/editorial-variants.mjs';

const temps = [];
const temp = () => { const d = mkdtempSync(path.join(tmpdir(), 'df-video-')); temps.push(d); return d; };
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const mp4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(32)]);
const code = (c) => (error) => error.code === c;

const fake = {calls: [], jobs: new Map(), next: 1, outputs: 'mp4'};
let server, url;
before(async () => {
  server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const at = new URL(req.url, 'http://x');
    fake.calls.push({method: req.method, path: at.pathname, query: at.searchParams, body, headers: req.headers});
    const send = (value, type = 'application/json') => { res.writeHead(200, {'content-type': type}); res.end(Buffer.isBuffer(value) ? value : JSON.stringify(value)); };
    if (req.method === 'POST' && at.pathname === '/upload/image') {
      assert.match(req.headers['content-type'], /^multipart\/form-data/);
      return send({name: /filename="([^"]+)"/.exec(body.toString('latin1'))[1], subfolder: '', type: 'input'});
    }
    if (req.method === 'POST' && at.pathname === '/prompt') {
      const {prompt} = JSON.parse(body);
      const id = `job-${fake.next++}`;
      fake.jobs.set(id, {state: 'queued', graph: prompt});
      return send({prompt_id: id, number: 1, node_errors: {}});
    }
    if (at.pathname === '/queue' && req.method === 'GET') {
      const entries = (state) => [...fake.jobs].filter(([, j]) => j.state === state).map(([id]) => [0, id]);
      return send({queue_running: entries('running'), queue_pending: entries('queued')});
    }
    if (at.pathname === '/queue') {
      for (const id of JSON.parse(body).delete) if (fake.jobs.get(id)?.state === 'queued') fake.jobs.delete(id);
      return res.writeHead(200).end();
    }
    if (at.pathname === '/interrupt') { fake.jobs.delete(JSON.parse(body).prompt_id); return res.writeHead(200).end(); }
    if (at.pathname.startsWith('/history/')) {
      const id = at.pathname.slice('/history/'.length);
      const job = fake.jobs.get(id);
      if (job?.state !== 'done') return send({});
      const file = fake.outputs === 'mp4' ? 'clip_00001_.mp4' : 'still_00001_.png';
      return send({[id]: {status: {status_str: 'success', completed: true}, outputs: {11: {images: [{filename: file, subfolder: 'video', type: 'output'}], animated: [true]}}}});
    }
    if (at.pathname === '/view') return send(mp4, 'video/mp4');
    res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); temps.forEach((d) => rmSync(d, {recursive: true, force: true})); });

const env = () => ({DRISHYAFORGE_COMFYUI_URL: url, DRISHYAFORGE_COMFYUI_WORKFLOW: 'wan22-ti2v-5b', DRISHYAFORGE_VIDEO_TERMS: 'commercial,modify,redistribute'});
const inspect = async (file) => (file.endsWith('.mp4') ? {kind: 'video', width: 1280, height: 704, duration: 5} : {kind: 'image', width: 100, height: 100});

/** A project with one still on the timeline. */
const project = async (rights = {status: 'owned'}) => {
  const engine = createEngine({dir: temp(), deps: {inspect, env: env()}});
  const {id} = engine.createProject({name: 'p', brief: {formats: ['landscape']}});
  const file = path.join(temp(), 'ramen_bowl.png');
  writeFileSync(file, png);
  const {asset} = await engine.importAsset(id, file, {rights});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 's1', duration: 4, layers: [{id: 'still', type: 'image', assetId: asset.id}]}}]);
  return {engine, id, assetId: asset.id};
};
const finish = () => { for (const job of fake.jobs.values()) job.state = 'done'; };

test('a still becomes a clip: plan, generate, poll, fetch, place on the timeline', async () => {
  const {engine, id, assetId} = await project();
  const media = projectMedia(createMediaService({env: env(), dir: temp()}), engine, id);
  const plan = await engine.planMotion(id, {sceneId: 's1', layerId: 'still', intent: 'rise'});
  assert.equal(plan.provider.available, true);
  assert.equal(plan.request.assetId, assetId);
  assert.match(plan.request.prompt, /ramen bowl Motion: steam/);
  engine.applyEdit(id, plan.ops);
  // Asked for and not made: a final render refuses, so the still cannot pass for motion.
  assert.throws(() => engine.requestRender(id, {quality: 'final', formats: ['landscape'], start: false}), code('MOTION_NOT_GENERATED'));

  const estimate = await media.estimate(plan.request);
  assert.deepEqual([estimate.estimatedUsd, estimate.provider, estimate.license], [0, 'comfyui', 'Apache-2.0']);
  const started = await media.generate(plan.request, {});
  assert.equal(started.state, 'pending', 'a server on this computer needs no consent and no price');

  const sent = fake.jobs.get(`job-${fake.next - 1}`).graph;
  assert.equal(sent['4'].inputs.text, plan.request.prompt);
  assert.match(sent['12'].inputs.image, /^df-[0-9a-f]{24}\.png$/);
  assert.deepEqual(sent['7'].inputs.start_image, ['12', 0]);
  assert.deepEqual([sent['7'].inputs.width, sent['7'].inputs.height, sent['7'].inputs.length, sent['10'].inputs.fps], [1280, 704, 97, 24]);
  assert.equal(typeof sent['8'].inputs.seed, 'number');

  assert.equal((await media.job(started.jobId)).state, 'pending');
  finish();
  const done = await media.job(started.jobId);
  assert.equal(done.state, 'done');
  assert.equal(done.rights.derivedFrom.assetId, assetId);
  assert.equal(done.rights.aiGenerated, true);
  engine.applyEdit(id, done.placement.ops, {baseRevision: done.placement.baseRevision});
  const [layer] = engine.getProject(id).doc.timeline.scenes[0].layers;
  assert.deepEqual([layer.type, layer.assetId, layer.muted, layer.generatedMotion], ['video', done.assetId, true, {intent: 'rise', from: assetId}]);
  assert.equal(media.jobs()[0].state, 'done');
});

test('a picture whose rights are unknown does not give a cleared clip', async () => {
  const {engine, id} = await project({status: 'unverified'});
  const media = projectMedia(createMediaService({env: env(), dir: temp()}), engine, id);
  const plan = await engine.planMotion(id, {sceneId: 's1', layerId: 'still'});
  const started = await media.generate(plan.request, {});
  finish();
  assert.equal((await media.job(started.jobId)).rights.status, 'unverified');
});

test('a no-derivatives picture is refused before anything is sent', async () => {
  const {engine, id} = await project({status: 'licensed', license: 'CC-BY-ND', version: '4.0', creator: 'a', sourcePage: 'https://example.org/a'});
  const media = projectMedia(createMediaService({env: env(), dir: temp()}), engine, id);
  const plan = await engine.planMotion(id, {sceneId: 's1', layerId: 'still'});
  const before = fake.calls.length;
  await assert.rejects(media.generate(plan.request, {}), code('RIGHTS_REFUSED'));
  assert.equal(fake.calls.length, before);
});

test('a pending job is cancelled, and only a running one is interrupted', async () => {
  const {engine, id} = await project();
  const media = projectMedia(createMediaService({env: env(), dir: temp()}), engine, id);
  const queued = await media.generate({kind: 'video', prompt: 'a boat on water'}, {});
  const from = fake.calls.length;
  assert.equal((await media.cancel(queued.jobId)).state, 'cancelled');
  assert.ok(!fake.calls.slice(from).some((c) => c.path === '/interrupt'));
  const running = await media.generate({kind: 'video', prompt: 'a kite'}, {});
  fake.jobs.get(`job-${fake.next - 1}`).state = 'running';
  await media.cancel(running.jobId);
  assert.ok(fake.calls.slice(from).some((c) => c.path === '/interrupt'));
  assert.equal((await media.job(running.jobId)).state, 'cancelled');
});

test('a workflow that saves no MP4 fails; nothing else is taken in its place', async () => {
  const {engine, id} = await project();
  const media = projectMedia(createMediaService({env: env(), dir: temp()}), engine, id);
  const started = await media.generate({kind: 'video', prompt: 'a lamp'}, {});
  finish();
  fake.outputs = 'png';
  const found = await media.job(started.jobId);
  fake.outputs = 'mp4';
  assert.equal(found.state, 'failed');
  assert.match(found.message, /MP4/);
});

test('a job is asked of the service that took it, and a restarted server expires it', async () => {
  const {engine, id} = await project();
  const dir = temp();
  const made = await projectMedia(createMediaService({env: env(), dir}), engine, id).generate({kind: 'video', prompt: 'a candle'}, {});
  // The configured default changes afterwards.
  const changed = {...env(), DRISHYAFORGE_VIDEO_PROVIDER: 'openrouter', DRISHYAFORGE_VIDEO_MODEL: 'x/y', OPENROUTER_API_KEY: 'sk-test'};
  fake.jobs.clear();
  const found = await projectMedia(createMediaService({env: changed, dir}), engine, id).job(made.jobId);
  assert.equal(found.state, 'failed');
  assert.match(found.message, /expired/);
});

test('another machine needs consent and a stated price; the workflow cannot be rewritten by a prompt', () => {
  const remote = comfyui({...env(), DRISHYAFORGE_COMFYUI_URL: 'https://gpu.example'});
  assert.equal(remote.remote, true);
  assert.ok(Number.isNaN(remote.cost({seconds: 5})));
  assert.equal(comfyui({...env(), DRISHYAFORGE_COMFYUI_URL: 'https://gpu.example', DRISHYAFORGE_VIDEO_USD_PER_SECOND: '0'}).cost({seconds: 5}), 0);
  assert.throws(() => comfyui({...env(), DRISHYAFORGE_COMFYUI_URL: 'http://gpu.example'}), code('PROVIDER_CONFIG'));
  const graph = {1: {class_type: 'X', inputs: {text: 'a {{prompt}} b', seed: '{{seed}}'}}};
  assert.deepEqual(fillWorkflow(graph, {prompt: '"}, "2": {{seed}}', seed: 7})['1'].inputs, {text: 'a "}, "2": {{seed}} b', seed: 7});
});

test('a user workflow must be in API format and use the picture it is given', async () => {
  const file = path.join(temp(), 'w.json');
  writeFileSync(file, JSON.stringify({nodes: []}));
  const bad = comfyui({DRISHYAFORGE_COMFYUI_URL: url, DRISHYAFORGE_COMFYUI_WORKFLOW: file});
  await assert.rejects(bad.submit({prompt: 'x', seconds: 1}), code('PROVIDER_CONFIG'));
  writeFileSync(file, JSON.stringify({1: {class_type: 'X', inputs: {text: '{{prompt}}'}}}));
  const textOnly = comfyui({DRISHYAFORGE_COMFYUI_URL: url, DRISHYAFORGE_COMFYUI_I2V_WORKFLOW: file});
  assert.deepEqual(textOnly.inputs, ['image']);
  await assert.rejects(textOnly.submit({prompt: 'x', seconds: 1, image: {data: png, extension: '.png'}}), /no \{\{image\}\}/);
  for (const name of ['t2v', 'i2v']) JSON.parse(readFileSync(new URL(`../config/comfyui/wan22-ti2v-5b.${name}.json`, import.meta.url), 'utf8'));
});

test('one provider is used, never another in its place; adapters can be added and are checked', () => {
  assert.equal(generatorFromEnv('video', env()).id, 'comfyui');
  assert.equal(generatorFromEnv('video', {DRISHYAFORGE_VIDEO_PROVIDER: 'openrouter', DRISHYAFORGE_COMFYUI_URL: url}), null);
  assert.equal(generatorFromEnv('video', {}), null);
  registerVideoProvider('house-model', () => ({id: 'house-model', kind: 'video', async: true}));
  assert.throws(() => generatorFromEnv('video', {}, {}, 'house-model'), code('PROVIDER_CONFIG'));
});

const variantDoc = () => ({...emptyDocument({formats: ['vertical']}), assets: ['one', 'two', 'three'].map((id) => ({id, kind: 'image', file: `sources/${id}.png`, name: `${id}.png`, width: 1000, height: 1000}))});
const input = {variant: 'caption-led', assetIds: ['one', 'two', 'three'], script: ['Fresh today.', 'Made slowly.', 'Come taste it.'], motion: {intent: 'ambient', roles: {hook: 'turn'}}};

test('a variant asks for motion, drops the camera push and says so when nothing can make it', () => {
  const doc = variantDoc();
  const none = planVariant(doc, input, {env: {}});
  assert.equal(none.ready, false);
  assert.match(none.missing.find((m) => m.role === 'motion').message, /not animated in its place/);
  const stills = applyOps(doc, none.ops).timeline.scenes.flatMap((s) => s.layers).filter((l) => l.type === 'image');
  assert.ok(stills.length >= 3);
  assert.ok(stills.every((l) => l.generatedMotion && !l.zoom));
  assert.equal(none.motion.requests[0].intent, 'turn');
  const able = planVariant(variantDoc(), input, {env: env()});
  assert.equal(able.ready, true);
  assert.equal(able.motion.provider.provider, 'comfyui');
  assert.equal(planVariant(variantDoc(), {...input, motion: undefined}, {env: {}}).motion, undefined);
  assert.equal(motionProvider({}, {fromStill: false}).available, false);
});

test('motion from words alone is placed as its own layer', () => {
  const doc = {...emptyDocument(), assets: [{id: 'v', kind: 'video', file: 'sources/v.mp4', duration: 2}]};
  const based = applyOps(doc, [{op: 'addScene', scene: {id: 's1', duration: 4, layers: []}}]);
  const placed = placeMotion(based, {sceneId: 's1', assetId: 'v'});
  assert.equal(applyOps(based, placed.ops).timeline.scenes[0].layers[0].type, 'video');
  assert.match(placed.warnings[0], /held/);
});

test('command line and REST reach motion, the job list and cancel', async () => {
  const {engine, id} = await project();
  const file = path.join(temp(), 'motion.json');
  writeFileSync(file, JSON.stringify({sceneId: 's1', layerId: 'still'}));
  assert.equal((await run(['motion', id, file], engine)).request.kind, 'video');

  const dir = temp();
  const routes = providerRoutes({P: '([\\w-]+)', route: (method, pattern, handler) => ({method, pattern, handler}),
    body: async (ctx) => ctx.payload, create: () => createMediaService({env: env(), dir})});
  const call = (method, pattern, ctx, ...ids) => routes.find((r) => r.method === method && r.pattern === pattern).handler({engine, env: env(), ...ctx}, ...ids);
  const P = '([\\w-]+)';
  const started = await call('POST', `projects/${P}/generate`, {payload: {kind: 'video', prompt: 'a paper boat'}}, id);
  assert.equal((await call('GET', `projects/${P}/generate/jobs`, {}, id))[0].id, started.jobId);
  assert.equal((await call('POST', `projects/${P}/generate/jobs/${P}/cancel`, {payload: {}}, id, started.jobId)).state, 'cancelled');
});

test('a finished job is not cancelled away, and a changed timeline keeps the clip', async () => {
  const {engine, id} = await project();
  const media = projectMedia(createMediaService({env: env(), dir: temp()}), engine, id);
  const plan = await engine.planMotion(id, {sceneId: 's1', layerId: 'still'});
  const started = await media.generate(plan.request, {});
  finish();
  await assert.rejects(media.cancel(started.jobId), code('PROVIDER_FAILED'));
  engine.applyEdit(id, [{op: 'removeLayer', sceneId: 's1', layerId: 'still'}]);
  const done = await media.job(started.jobId);
  assert.equal(done.state, 'done');
  assert.deepEqual(done.placement.ops, []);
  assert.match((await media.job(started.jobId)).placement.warnings[0], /changed/);
});
