// The review connected to the surfaces, with a fake model and a fake FFmpeg: no media, no network beyond loopback.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {configure, createApiServer} from '../api/server.mjs';
import {mockProvider} from '../engine/brain/providers.mjs';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';
import {updateJob} from '../engine/jobs.mjs';
import {openLedger} from '../engine/providers/budget.mjs';
import {projectMedia} from '../engine/providers/index.mjs';
import {usageSummary} from '../engine/usage.mjs';
import {remoteTools, scopeFor} from '../mcp/remote-tools.mjs';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

const setup = async (t, {env = {}, reply = {findings: []}, options = {}} = {}) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-connect-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const provider = {...mockProvider([reply], {remote: true}), maxPrice: {prompt: 1, completion: 2}};
  const ran = [];
  const deps = {
    env: {DRISHYAFORGE_MEDIA_CONSENT: 'send-media-requests', DRISHYAFORGE_MEDIA_LEDGER_DIR: path.join(root, 'ledger'), ...env},
    reviewProvider: provider, ffmpeg: async (args) => { ran.push(args); writeFileSync(args.at(-1), 'x'); },
    startWorker: () => {}, inspect: async () => ({kind: 'image', width: 1920, height: 1080}),
  };
  const engine = createEngine({dir: path.join(root, 'projects'), deps, ...options});
  const {id} = engine.createProject({name: 'R'});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 's1', duration: 3, layers: [{id: 't', type: 'title', text: 'Hi'}]}}]);
  return {root, engine, id, provider, ran};
};

const rendered = (engine, id) => {
  const job = engine.requestRender(id, {formats: ['landscape'], quality: 'preview', start: false});
  const out = path.join(engine.projectDir(id), 'exports', job.id);
  mkdirSync(out, {recursive: true});
  writeFileSync(path.join(out, 'preview.mp4'), 'mock video');
  writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({sceneTimes: [{sceneId: 's1', start: 0, duration: 8}]}));
  updateJob(engine.projectDir(id), job.id, {state: 'done', artifacts: [{name: 'preview.mp4', kind: 'video', bytes: 10}]});
  return job;
};

test('a finished render is looked at only with consent, an accepted price and room in the budget', async (t) => {
  const {root, engine, id, provider, ran} = await setup(t);
  await assert.rejects(engine.reviewRender(id, {analyse: true, consent: true, maxUsd: 1}), {code: 'NOT_READY'});
  rendered(engine, id);
  await assert.rejects(engine.reviewRender(id, {analyse: true, maxUsd: 1}), {code: 'CONSENT_REQUIRED'});
  await assert.rejects(engine.reviewRender(id, {analyse: true, consent: true}), {code: 'BRAIN_BUDGET'});
  assert.deepEqual([ran.length, provider.calls.length], [0, 0]);
  const result = await engine.reviewRender(id, {analyse: true, consent: true, maxUsd: 1});
  assert.equal(result.samples.frames, 3);
  // Sample moments follow the render's own scene lengths.
  assert.ok(ran.some((args) => args.includes('4')));
  assert.equal(openLedger(path.join(root, 'ledger')).entries()[0].kind, 'review');
  assert.equal(usageSummary(engine.projectDir(id)).byKind.review.calls, 1);
  // Without `analyse` nothing is sent.
  await engine.reviewRender(id);
  assert.equal(provider.calls.length, 1);
});

test('refused when unconfigured, without the switch, over budget or on a service for remote clients', async (t) => {
  const request = {analyse: true, consent: true, maxUsd: 1};
  const none = await setup(t, {env: {}});
  rendered(none.engine, none.id);
  const bare = createEngine({dir: path.join(none.root, 'projects'), deps: {env: {}}});
  await assert.rejects(bare.reviewRender(none.id, request), {code: 'UNAVAILABLE'});
  const off = await setup(t, {env: {DRISHYAFORGE_MEDIA_CONSENT: ''}});
  rendered(off.engine, off.id);
  await assert.rejects(off.engine.reviewRender(off.id, request), {code: 'CONSENT_REQUIRED'});
  const poor = await setup(t, {env: {DRISHYAFORGE_MEDIA_BUDGET_USD: '0'}});
  rendered(poor.engine, poor.id);
  await assert.rejects(poor.engine.reviewRender(poor.id, request), {code: 'BUDGET_EXCEEDED'});
  assert.equal(poor.provider.calls.length, 0);
  const remote = await setup(t, {options: {remote: true}});
  await assert.rejects(remote.engine.reviewRender(remote.id, request), {code: 'NOT_ENTITLED'});
});

test('an imported picture is described from the command line and over REST', async (t) => {
  const {root, engine, id, provider} = await setup(t, {reply: {summary: 'a loaf', moments: []}});
  const file = path.join(root, 'bread.png');
  writeFileSync(file, PNG);
  const {asset} = await engine.importAsset(id, file, {});
  assert.equal((await run(['footage', id, asset.id, '--analyse', '--consent', '--max-usd', '1'], engine)).summary, 'a loaf');

  const none = async () => null;
  const server = createApiServer(await configure({DF_PORT: '0'}), {engine, modules: {brain: none, templates: none, audio: none, assets: none, renderer: () => true, probe: () => true}});
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const first = await fetch(`${origin}/api/v1/session`);
  const headers = {cookie: first.headers.get('set-cookie').split(';')[0], 'x-df-csrf': (await first.json()).csrf, origin, 'content-type': 'application/json'};
  const res = await fetch(`${origin}/api/v1/projects/${id}/assets/${asset.id}/footage`, {method: 'POST', headers, body: JSON.stringify({analyse: true, consent: true, maxUsd: 1})});
  assert.equal((await res.json()).summary, 'a loaf');
  assert.equal(provider.calls.length, 2);
});

test('generation and transcription are counted for the render manifest', async (t) => {
  const {root, engine, id} = await setup(t);
  const project = engine.projectDir(id);
  const service = {
    generate: async () => ({state: 'pending', jobId: 'j1', provider: 'maker', model: 'm', estimatedUsd: 0.5}),
    jobStatus: async (jobId, {deliver}) => deliver({kind: 'video', costUsd: 0.4, file: path.join(root, 'v.png'), rights: {status: 'unverified'}, origin: 'ai-generated'}),
  };
  writeFileSync(path.join(root, 'v.png'), PNG);
  const media = projectMedia(service, engine, id);
  await media.generate({kind: 'video', prompt: 'p'});
  await media.job('j1');
  assert.deepEqual(usageSummary(project).byKind.video, {calls: 1, providers: {maker: 1}, estimatedUsd: 0.5, reportedUsd: 0.4, unreported: 0});
});

test('a tool that can spend or send is not announced as read-only, though a remote caller still reads with it', () => {
  const names = ['research_check', 'footage_review', 'footage_analyse'];
  // Read as text: the definitions need zod, which this test does without.
  const source = readFileSync(new URL('../mcp/tools.mjs', import.meta.url), 'utf8');
  for (const name of names) {
    const definition = source.slice(source.indexOf(`tool('${name}'`)).split(/\r?\n  tool\(/)[0];
    assert.match(definition, /\{openWorldHint: true\}\),/, name);
  }
  const shared = names.map((name) => ({name, annotations: {readOnlyHint: false, openWorldHint: true}}));
  assert.deepEqual(remoteTools(shared).map((t) => [scopeFor(t), t.annotations.openWorldHint]), names.map(() => ['df:read', false]));
});
