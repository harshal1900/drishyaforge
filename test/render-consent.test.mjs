// A render may use outside voice services for customer money only with consent for that render. All mocks.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {createEngine} from '../engine/index.mjs';
import {addNarration} from '../engine/render/narration.mjs';
import {resumeJob} from '../engine/jobs.mjs';
import {setBillingHook} from '../engine/providers/budget.mjs';
import {runJob} from '../engine/worker.mjs';
import {tenantEngines} from '../mcp/remote-tools.mjs';

const temps = [];
const temp = () => { const d = mkdtempSync(path.join(tmpdir(), 'df-consent-')); temps.push(d); return d; };
after(() => temps.forEach((d) => rmSync(d, {recursive: true, force: true})));

const env = {
  DRISHYAFORGE_BILLING_REQUIRED: 'yes', DRISHYAFORGE_MEDIA_CONSENT: 'send-media-requests', DRISHYAFORGE_VOICE_PROVIDERS: 'elevenlabs',
  ELEVENLABS_API_KEY: 'test-not-a-key', DRISHYAFORGE_ELEVENLABS_MODEL: 'm', DRISHYAFORGE_ELEVENLABS_VOICE_ID: 'v', DRISHYAFORGE_ELEVENLABS_USD_PER_1K_CHARS: '1',
};

const seen = async (media, extra = {}) => {
  const engine = createEngine({dir: temp()});
  const {id} = engine.createProject({name: 'p', brief: {narration: {mode: 'tts'}, formats: ['landscape']}});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 'a', type: 'title', duration: 4, props: {title: 'T'}, narration: [{id: 'l1', text: 'x'.repeat(100)}]}}], {baseRevision: 1});
  const job = engine.requestRender(id, {start: false, ...(media ? {media} : {})});
  let options;
  await runJob(engine.projectDir(id), job.id, {render: async (o) => { options = o; return []; }, env: {...env, ...extra}});
  return {local: !!options.localVoiceOnly, job: engine.getJob(id, job.id)};
};

test('without consent, or with a price below the estimate, only the local voice is allowed', async () => {
  assert.equal((await seen()).local, true);
  assert.equal((await seen({consent: true, maxUsd: 0.05})).local, true); // 100 characters cost $0.10
  assert.equal((await seen({consent: false, maxUsd: 5})).local, true);
  const accepted = await seen({consent: true, maxUsd: 0.1});
  assert.equal(accepted.local, false);
  assert.deepEqual(accepted.job.media, {consent: true, maxUsd: 0.1});
});

test('credits accepted on a hosted service are not spent by a worker that cannot charge for them', async () => {
  const media = {consent: true, maxUsd: 1, billed: true};
  // The server's own spawned worker has no billing hook, whether or not the operator set the variable.
  assert.equal((await seen(media, {DRISHYAFORGE_BILLING_REQUIRED: ''})).local, true);
  assert.equal((await seen(media)).local, true);
  setBillingHook({reserve: async () => ({allowed: true})});
  try { assert.equal((await seen(media)).local, false); } finally { setBillingHook(); }
});

test('a person running locally keeps their own configured services', async () => {
  assert.equal((await seen(undefined, {DRISHYAFORGE_BILLING_REQUIRED: ''})).local, false);
});

test('localOnly narration never touches a remote service and says so', async () => {
  const doc = {brief: {language: 'en', narration: {mode: 'tts'}}, assets: [], timeline: {scenes: [{id: 'a', duration: 8, narration: [{id: 'l1', text: 'hello', voice: 'someRemoteVoice'}]}]}};
  const speaker = {providers: [{id: 'elevenlabs', remote: true}], speak: async () => assert.fail('a remote service was called')};
  let asked;
  const synthesize = async ({spec}) => { asked = spec; throw new Error('stop before any audio'); };
  await assert.rejects(addNarration({doc, workDir: temp(), stageDir: temp(), files: {}, synthesize, speaker, localOnly: true}), /stop before any audio/);
  assert.equal(Object.values(asked.cast)[0].voice, 'am_puck');
});

test('a remote tenant never spends the operator\'s money on voices, also when a render is resumed', async () => {
  const engine = tenantEngines(temp())('tenant-a');
  const {id} = engine.createProject({name: 'p', brief: {narration: {mode: 'tts'}, formats: ['landscape']}});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 'a', duration: 4, narration: [{id: 'l1', text: 'hello'}]}}], {baseRevision: 1});
  const local = [];
  // The operator has consented to and configured a paid service for their own use.
  const run = (jobId) => runJob(engine.projectDir(id), jobId, {render: async (o) => { local.push(o.localVoiceOnly); throw new Error('stop'); }, env: {...env, DRISHYAFORGE_BILLING_REQUIRED: ''}});
  const job = engine.requestRender(id, {start: false, media: {consent: true, maxUsd: 100}});
  await run(job.id);
  await run(resumeJob(engine.projectDir(id), job.id));
  assert.deepEqual(local, [true, true]);
});
