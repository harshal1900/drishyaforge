// Spending limits across every paid path, with fake providers: nothing is sent anywhere.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {planRequest} from '../engine/brain/index.mjs';
import {mockProvider, ProviderError} from '../engine/brain/providers.mjs';
import {fileState, spentToday} from '../engine/brain/state.mjs';
import {createJob, readJob, resumeJob, updateJob} from '../engine/jobs.mjs';
import {limitsFromEnv, openLedger, spend} from '../engine/providers/budget.mjs';
import {createMediaService, projectMedia} from '../engine/providers/index.mjs';
import {createSpeaker} from '../engine/providers/speak.mjs';
import {connectReview} from '../engine/review-service.mjs';
import {emptyDocument, EngineError} from '../engine/schema.mjs';
import {usageSummary} from '../engine/usage.mjs';

const temp = (t) => { const dir = mkdtempSync(path.join(os.tmpdir(), 'df-caps-')); t.after(() => rmSync(dir, {recursive: true, force: true})); return dir; };
const account = (dir, env) => ({ledger: openLedger(dir), limits: limitsFromEnv(env), env});

test('concurrent calls are held before they run, per project and per job, and failures stay counted', async (t) => {
  const dir = temp(t);
  const env = {DRISHYAFORGE_PROJECT_BUDGET_USD: '1', DRISHYAFORGE_JOB_BUDGET_USD: '0.8'};
  let ran = 0;
  const work = async () => { ran++; await new Promise((r) => setTimeout(r, 5)); return {}; };
  const call = (project, job) => spend(account(dir, env), {provider: 'p', kind: 'image', usd: 0.4, project, job}, work);
  const results = await Promise.allSettled([call('a'), call('a'), call('a'), call('a')]);
  assert.deepEqual([results.filter((r) => r.status === 'fulfilled').length, ran], [2, 2]);
  assert.equal(results[2].reason.code, 'BUDGET_EXCEEDED');
  await call('b', 'j'); await call('b', 'j');
  await assert.rejects(call('c', 'j'), {code: 'BUDGET_EXCEEDED'});
  await assert.rejects(spend(account(dir, env), {provider: 'p', kind: 'image', usd: 0.4, project: 'd'}, async () => { throw new EngineError('PROVIDER_FAILED', 'no'); }),
    (error) => error.spent.estimatedUsd === 0.4);
  assert.deepEqual(openLedger(dir).entries().filter((e) => e.project === 'd').map((e) => [e.usd, e.outcome]), [[0.4, 'unknown']]);
  // An unreadable cap allows nothing, and an unpriced call is never made.
  await assert.rejects(spend(account(dir, {DRISHYAFORGE_PROJECT_BUDGET_USD: 'lots'}), {provider: 'p', kind: 'image', usd: 0.01, project: 'e'}, work), {code: 'BUDGET_EXCEEDED'});
  await assert.rejects(spend(account(dir, {}), {provider: 'p', kind: 'image', usd: NaN}, work), {code: 'PROVIDER_CONFIG'});
});

test('resuming a render keeps its spending key, so the per-job cap is not reset', async (t) => {
  const projectDir = temp(t), ledgerDir = temp(t), cacheDir = temp(t);
  const first = createJob(projectDir, {projectId: 'p', revision: 1, hash: 'h', formats: ['landscape']});
  updateJob(projectDir, first, {state: 'failed'});
  const second = resumeJob(projectDir, first);
  updateJob(projectDir, second, {state: 'failed'});
  const third = readJob(projectDir, resumeJob(projectDir, second));
  assert.equal(third.spendKey, first);

  const chain = [{id: 'fake', origin: 'x', model: 'm', remote: false, deliveries: ['conversational'], speed: {min: 1, max: 1}, voiceFor: () => 'v', cost: () => 0.4,
    synthesize: async () => { throw new EngineError('PROVIDER_FAILED', 'no'); }}];
  const speak = (job) => createSpeaker({env: {DRISHYAFORGE_MEDIA_LEDGER_DIR: ledgerDir, DRISHYAFORGE_JOB_BUDGET_USD: '0.5'}, chain, cacheDir, scope: {project: 'p', job}}).speak({text: 'hello'});
  assert.equal((await speak(first)).error.code, 'PROVIDER_FAILED');
  assert.equal((await speak(third.spendKey)).error.code, 'BUDGET_EXCEEDED');
  assert.equal((await speak('another')).error.code, 'PROVIDER_FAILED');
});

test('a failed paid request is in the project\'s own record too', async (t) => {
  const root = temp(t);
  const engine = {getProject: () => ({}), projectDir: () => root};
  const service = {generate: async (request, {projectId}) => spend(account(path.join(root, 'ledger'), {}), {provider: 'maker', kind: 'image', usd: 0.2, project: projectId},
    async () => { throw new EngineError('PROVIDER_FAILED', 'no'); })};
  await assert.rejects(projectMedia(service, engine, 'p').generate({kind: 'image', prompt: 'x'}), {code: 'PROVIDER_FAILED'});
  assert.deepEqual(usageSummary(root).byKind.image, {calls: 1, providers: {maker: 1}, estimatedUsd: 0.2, reportedUsd: 0, unreported: 1});
  assert.equal(openLedger(path.join(root, 'ledger')).entries()[0].project, 'p');
});

const reviewed = (t, env = {}, provider = {}) => {
  const root = temp(t);
  const projectDir = path.join(root, 'projects', 'p1');
  const fake = {...mockProvider(provider.replies ?? [{findings: []}], {remote: true}), maxPrice: {prompt: 1, completion: 2}};
  const all = {DRISHYAFORGE_MEDIA_CONSENT: 'send-media-requests', DRISHYAFORGE_MEDIA_LEDGER_DIR: path.join(root, 'ledger'), DRISHYAFORGE_BRAIN_STATE: path.join(root, 'state.json'), ...env};
  const connect = () => connectReview({env: all, projectDir, consent: true, maxUsd: 5, provider: fake});
  const input = {context: {scenes: []}, frames: [{sceneId: 'a', time: 1, data: 'eA=='}]};
  return {root, projectDir, fake, connect, look: () => connect().analyser.analyse(input)};
};

test('a frame review obeys every DRISHYAFORGE_BRAIN_MAX_* cap before the model is called', async (t) => {
  for (const env of [{DRISHYAFORGE_BRAIN_MAX_COST_USD: '0.001'}, {DRISHYAFORGE_BRAIN_MAX_INPUT_TOKENS: '10'}, {DRISHYAFORGE_BRAIN_MAX_DAY_USD: '0'}, {DRISHYAFORGE_BRAIN_MAX_PROJECT_DAY_USD: '0.001'}]) {
    const {fake, look} = reviewed(t, env);
    await assert.rejects(look(), {code: 'BRAIN_BUDGET'}, Object.keys(env)[0]);
    assert.equal(fake.calls.length, 0);
  }
  const short = reviewed(t, {DRISHYAFORGE_BRAIN_MAX_OUTPUT_TOKENS: '100'});
  await short.look();
  assert.equal(short.fake.calls[0].maxOutputTokens, 100);
  assert.throws(() => reviewed(t, {DRISHYAFORGE_BRAIN_REQUIRE_RESERVATION: 'yes'}).connect(), {code: 'BRAIN_CREDITS'});
});

test('reviews share the planner\'s day: concurrent ones cannot overspend, failures count, refusals give back', async (t) => {
  // One review of this input costs a little over 0.004.
  const one = reviewed(t, {DRISHYAFORGE_BRAIN_MAX_DAY_USD: '0.007'});
  const results = await Promise.allSettled([one.look(), one.look()]);
  assert.deepEqual([results.map((r) => r.status), one.fake.calls.length], [['fulfilled', 'rejected'], 1]);

  const failing = reviewed(t, {DRISHYAFORGE_BRAIN_MAX_DAY_USD: '0.007'}, {replies: [new ProviderError('down', {status: 500})]});
  await assert.rejects(failing.look(), /down/);
  await assert.rejects(failing.look(), {code: 'BRAIN_BUDGET'});
  assert.equal(usageSummary(failing.projectDir).byKind.review.unreported, 1);

  const refused = reviewed(t, {DRISHYAFORGE_BRAIN_MAX_DAY_USD: '1', DRISHYAFORGE_PROJECT_BUDGET_USD: '0'});
  await assert.rejects(refused.look(), {code: 'BUDGET_EXCEEDED'});
  assert.equal(spentToday(fileState(path.join(refused.root, 'state.json')).read(), {key: 'p1'}).totalUsd, 0);
  assert.equal(refused.fake.calls.length, 0);
});

test('planning is held against the project cap, retries included, across restarts', async (t) => {
  const ledgerDir = temp(t);
  const env = {DRISHYAFORGE_PROJECT_BUDGET_USD: '0.02', DRISHYAFORGE_MEDIA_LEDGER_DIR: ledgerDir, DRISHYAFORGE_BRAIN_MAX_OUTPUT_TOKENS: '1000'};
  const price = {prompt: 1, completion: 10}; // a call holds a little over 0.01
  const down = new ProviderError('down', {status: 500, retryable: true, retryAfterMs: 1});
  const ask = () => {
    const provider = {...mockProvider([down], {remote: true}), maxPrice: price};
    return planRequest({project: {id: 'p1', doc: emptyDocument()}, request: 'make it shorter', provider, env}).then(() => provider.calls.length);
  };
  assert.equal(await ask(), 1); // the retry no longer fits
  assert.equal(await ask(), 0); // nor does a new process: the failed call is still counted
  const [entry] = openLedger(ledgerDir).entries();
  assert.deepEqual([entry.pool, entry.project, openLedger(ledgerDir).spent()], ['model', 'p1', 0]);
});

test('the media service keeps the same record as renders when the record\'s folder is set', (t) => {
  const ledgerDir = temp(t), own = temp(t), env = {DRISHYAFORGE_MEDIA_LEDGER_DIR: ledgerDir};
  openLedger(ledgerDir).reserve({provider: 'p', kind: 'voice', usd: 0.25}, {maxRequestUsd: 1, budgetUsd: 1});
  assert.equal(createMediaService({env}).status().spentUsd, 0.25);
  // A folder named by the caller, one per hosted customer, is kept apart.
  assert.equal(createMediaService({env, dir: own}).status().spentUsd, 0);
});

test('a failed voice request that may be billed is reported for the usage record', async (t) => {
  const charged = [];
  const chain = [{id: 'fake', origin: 'x', model: 'm', remote: false, deliveries: ['conversational'], speed: {min: 1, max: 1}, voiceFor: () => 'v', cost: () => 0.1,
    synthesize: async () => { throw new EngineError('PROVIDER_FAILED', 'no'); }}];
  await createSpeaker({env: {DRISHYAFORGE_MEDIA_LEDGER_DIR: temp(t)}, chain, cacheDir: temp(t), onFailedCharge: (c) => charged.push(c)}).speak({text: 'hello'});
  assert.deepEqual(charged, [{provider: 'fake', estimatedUsd: 0.1}]);
});

test('two looks at a finished video at once settle and deliver it once', async (t) => {
  const reply = (body, type = 'application/json', status = 200) => new Response(type === 'application/json' ? JSON.stringify(body) : body, {status, headers: {'content-type': type}});
  const fetch = async (url) => {
    if (String(url).endsWith('/videos')) return reply({id: 'job-1', status: 'pending'}, 'application/json', 202);
    if (String(url).includes('/content')) return reply(Buffer.from('\0\0\0\x18ftypisom\0\0\0\0isommp42', 'latin1'), 'video/mp4');
    return reply({id: 'job-1', status: 'completed', unsigned_urls: ['https://openrouter.ai/api/v1/videos/job-1/content?index=0'], usage: {cost: 0.4}});
  };
  const settled = [];
  const billing = {reserve: async () => ({allowed: true, reservationId: 'r'}), reconcile: async (x) => { settled.push(x); }, release: async () => {}};
  const env = {DRISHYAFORGE_MEDIA_CONSENT: 'send-media-requests', DRISHYAFORGE_IMAGE_BASE_URL: 'https://openrouter.ai/api/v1', OPENROUTER_API_KEY: 'fake',
    DRISHYAFORGE_VIDEO_MODEL: 'some/video', DRISHYAFORGE_VIDEO_USD_PER_SECOND: '0.1'};
  const service = createMediaService({env, dir: temp(t), fetch, billing});
  const {jobId} = await service.generate({kind: 'video', prompt: 'waves', seconds: 5}, {consent: true, maxUsd: 0.5});
  let delivered = 0;
  const look = () => service.jobStatus(jobId, {consent: true, deliver: async () => { delivered++; return {assetId: 'a1'}; }});
  assert.deepEqual((await Promise.all([look(), look()])).map((j) => j.state), ['done', 'done']);
  assert.deepEqual([delivered, settled.length], [1, 1]);
});
