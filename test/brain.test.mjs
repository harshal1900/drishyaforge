import assert from 'node:assert/strict';
import {test} from 'node:test';
import {httpProvider, mockProvider, planRequest, providerFromEnv} from '../engine/brain/index.mjs';
import {buildContext} from '../engine/brain/context.mjs';
import {checkOps} from '../engine/brain/validate.mjs';
import {applyOps} from '../engine/ops.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const withScenes = () => {
  const doc = emptyDocument();
  doc.assets = [{id: 'clip', kind: 'video', file: 'sources/private-name.mp4', name: 'Jane home.mp4', duration: 20, hasAudio: true}];
  doc.timeline.scenes = [1, 2, 3].map((n) => ({
    id: `s${n}`, duration: 6,
    layers: [{id: `v${n}`, type: 'video', assetId: 'clip', muted: true}],
    narration: [{id: `n${n}`, text: `Line ${n}`}],
  }));
  return doc;
};
const plan = (doc, request, extra = {}) => planRequest({project: {doc}, request, env: {}, ...extra});

test('a script becomes a storyboard from the person\'s own words, without changing the document', async () => {
  const doc = emptyDocument();
  const before = JSON.stringify(doc);
  const result = await plan(doc, 'create a 30 second ad storyboard, script:\nFresh bread every morning.\nBaked in our own oven.\nVisit us today.');
  assert.equal(result.provider, 'offline');
  assert.equal(JSON.stringify(doc), before);
  const next = applyOps(doc, result.ops);
  assert.equal(next.timeline.scenes.length, 3);
  assert.deepEqual(next.timeline.scenes.map((s) => s.role), ['hook', 'explain', 'cta']);
  assert.equal(next.brief.genre, 'marketing');
  assert.equal(next.brief.durationTargetSeconds, 30);
});

test('a request without enough content gets one short question', async () => {
  const result = await plan(emptyDocument(), 'make a video about bread');
  assert.deepEqual(result.ops, []);
  assert.equal(result.questions.length, 1);
});

test('common edits produce operations that apply', async () => {
  const doc = withScenes();
  const shorter = applyOps(doc, (await plan(doc, 'make scene 3 shorter')).ops);
  assert.equal(shorter.timeline.scenes[2].duration, 4.5);
  const voice = applyOps(doc, (await plan(doc, 'keep my voice')).ops);
  assert.equal(voice.brief.narration.mode, 'original');
  assert.equal(voice.timeline.scenes[0].layers[0].muted, undefined);
  const cinematic = applyOps(doc, (await plan(doc, 'make the ad more cinematic')).ops);
  assert.equal(cinematic.brief.style, 'cinematic');
  assert.equal(cinematic.timeline.scenes[1].transitionIn.type, 'fade');
  const removed = applyOps(doc, (await plan(doc, 'delete scenes 2 and 3')).ops);
  assert.deepEqual(removed.timeline.scenes.map((s) => s.id), ['s1']);
  assert.match((await plan(doc, 'add captions')).explanation, /already on/);
});

test('unclear, negated and out-of-range requests are asked about, not guessed', async () => {
  for (const request of ['make it better', 'don\'t add captions', 'make scene 9 longer']) {
    const result = await plan(withScenes(), request);
    assert.deepEqual(result.ops, [], request);
    assert.ok(result.questions.length, request);
  }
});

test('the context holds no file names or paths, and transcripts only with consent', () => {
  const doc = withScenes();
  doc.brief.goal = 'see /Users/jane/Desktop/notes.txt';
  doc.transcripts = {clip: {source: 'manual', segments: [{start: 0, end: 1, text: 'private words'}]}};
  const text = JSON.stringify(buildContext(doc));
  for (const hidden of ['private-name', 'Jane home', '/Users/jane', 'private words']) assert.ok(!text.includes(hidden), hidden);
  assert.ok(JSON.stringify(buildContext(doc, {transcripts: true})).includes('private words'));
});

test('model operations are refused when they reach outside the project', () => {
  const doc = withScenes();
  const refused = [
    [{op: 'addAsset', asset: {id: 'x', kind: 'image', file: 'x.png'}}],
    [{op: 'publish'}],
    [{op: 'updateLayer', sceneId: 's1', layerId: 'v1', changes: {src: 'a'}}],
    [{op: 'updateBrief', changes: {brand: {font: 'https://evil.example/f.woff'}}}],
    [{op: 'updateBrief', changes: {brand: {colors: {primary: 'url(//evil.example)'}}}}],
    [{op: 'updateLayer', sceneId: 's1', layerId: 'v1', changes: {assetId: 'other'}}],
    [{op: 'setTranscript', assetId: 'clip', segments: []}],
  ];
  for (const ops of refused) assert.throws(() => checkOps(doc, ops), {code: 'BRAIN_OUTPUT'}, JSON.stringify(ops));
});

test('a valid model reply is returned and usage is reported', async () => {
  const provider = mockProvider([{ops: [{op: 'updateScene', sceneId: 's1', changes: {duration: 3}}], explanation: 'Shorter.'}]);
  const usage = [];
  const result = await plan(withScenes(), 'tighten the start', {provider, onUsage: (u) => usage.push(u)});
  assert.equal(result.provider, 'mock:mock-model');
  assert.equal(result.ops.length, 1);
  assert.equal(usage[0].attempts, 1);
});

test('bad replies are retried a bounded number of times, then planned offline', async () => {
  const provider = mockProvider(['not json']);
  const result = await plan(withScenes(), 'add captions', {provider});
  assert.equal(provider.calls.length, 3);
  assert.equal(result.provider, 'offline');
  assert.match(result.explanation, /BRAIN_OUTPUT/);
});

test('caps, timeout and cancellation stop a model call', async () => {
  const never = mockProvider([() => new Promise(() => {})]);
  const slow = await plan(withScenes(), 'add captions', {provider: never, limits: {timeoutMs: 20}});
  assert.match(slow.explanation, /BRAIN_TIMEOUT/);
  const big = mockProvider(['{}']);
  assert.match((await plan(withScenes(), 'add captions', {provider: big, limits: {maxInputTokens: 10}})).explanation, /BRAIN_BUDGET/);
  assert.equal(big.calls.length, 0);
  const controller = new AbortController();
  const pending = plan(withScenes(), 'add captions', {provider: never, signal: controller.signal});
  controller.abort();
  await assert.rejects(pending, {code: 'CANCELLED'});
});

test('remote models stay off without key, model, consent and price ceiling', () => {
  const full = {
    DRISHYAFORGE_BRAIN_PROVIDER: 'openrouter', DRISHYAFORGE_BRAIN_MODEL: 'vendor/model', DRISHYAFORGE_BRAIN_CONSENT: 'send-project-text',
    OPENROUTER_API_KEY: 'not-a-real-value', DRISHYAFORGE_BRAIN_MAX_PRICE_PROMPT: '1', DRISHYAFORGE_BRAIN_MAX_PRICE_COMPLETION: '2',
  };
  assert.equal(providerFromEnv({}), null);
  assert.equal(providerFromEnv(full).id, 'openrouter');
  for (const name of Object.keys(full)) assert.equal(providerFromEnv({...full, [name]: ''}), null, name);
  assert.equal(providerFromEnv({DRISHYAFORGE_BRAIN_PROVIDER: 'local', DRISHYAFORGE_BRAIN_MODEL: 'm', DRISHYAFORGE_BRAIN_BASE_URL: 'https://models.example/v1'}), null);
});

test('the adapter refuses plain http off this machine and never echoes a response body', async () => {
  assert.throws(() => httpProvider({id: 'x', baseUrl: 'http://models.example/v1', model: 'm'}), {code: 'BRAIN_CONFIG'});
  const provider = httpProvider({id: 'x', baseUrl: 'http://127.0.0.1:1/v1', model: 'm', fetchImpl: async (url, options) => {
    assert.equal(options.redirect, 'error');
    return {ok: false, status: 401, headers: new Map(), text: async () => 'account details'};
  }});
  await assert.rejects(provider.complete({messages: [], maxOutputTokens: 1}), (error) => error.status === 401 && !error.retryable && !error.message.includes('account'));
});
