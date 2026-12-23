// Spending limits, reservations, escalation, the circuit breaker and the registry refresh. Every model is a fake.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {
  createRouter, explainRoute, fetchOpenRouterModels, fileState, httpProvider, limitsFromEnv, memoryState,
  mockProvider, planRequest, REFRESH_CONSENT, refreshRegistry,
} from '../engine/brain/index.mjs';
import {ProviderError} from '../engine/brain/providers.mjs';
import {record, reserve, spentToday} from '../engine/brain/state.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const doc = () => {
  const d = emptyDocument();
  d.timeline.scenes = [{id: 's1', duration: 6, layers: [], narration: []}];
  return d;
};
const ops = [{op: 'updateScene', sceneId: 's1', changes: {duration: 3}}];
const good = JSON.stringify({ops});
/** `script(modelId)` returns reply text, a reply object or an Error. */
const fake = (asked, script = () => good) => ({
  id: 'vendor', remote: true, consent: true, model: () => undefined,
  async complete({model}) {
    asked.push(model);
    const reply = script(model);
    if (reply instanceof Error) throw reply;
    return {usage: {inputTokens: 1000, outputTokens: 100}, ...(typeof reply === 'string' ? {text: reply} : reply)};
  },
});
const model = (name, quality, price) => ({name, provider: 'vendor', model: `id-${name}`, quality, price: {prompt: price, completion: price}, capabilities: ['json'], contextTokens: 100_000});
const MODELS = [model('small', 1, 0.1), model('medium', 3, 1), model('large', 5, 5)];
const router = (asked, script, config = {}, options = {}) => createRouter({models: MODELS, floors: {simple: 1}, ...config}, {env: {}, providers: {vendor: fake(asked, script)}, ...options});
const run = (r, extra = {}) => planRequest({project: {id: 'p1', doc: doc()}, request: 'make scene 1 shorter', router: r, env: {}, ...extra});

/** A credit account: holds, commits and releases are all visible. */
const account = (balance = Infinity) => {
  const log = [];
  const state = {held: 0, spent: 0};
  return {
    log, state,
    reserve: async ({amountUsd, model: id, attempt, key}) => {
      if (state.held + state.spent + amountUsd > balance) throw new Error('no credits');
      state.held += amountUsd;
      log.push(['reserve', id, attempt, key]);
      return {
        commit: (usd) => { state.held -= amountUsd; state.spent += usd; log.push(['commit', id]); },
        release: () => { state.held -= amountUsd; log.push(['release', id]); },
      };
    },
  };
};

test('every remote attempt is reserved first and reconciled after, retries and escalation included', async () => {
  const asked = [], money = account();
  const result = await run(router(asked, (id) => (id === 'id-small' ? 'not json' : good)), {reserve: money.reserve});
  assert.deepEqual(money.log.map((l) => l.slice(0, 2)), [['reserve', 'id-small'], ['commit', 'id-small'], ['reserve', 'id-medium'], ['commit', 'id-medium']]);
  assert.equal(money.log[0][3], 'p1');
  assert.equal(money.state.held, 0);
  assert.ok(Math.abs(money.state.spent - result.usage.costUsd) < 1e-12);
});

test('a rejected call is released; one that may have been billed is charged at its worst', async () => {
  for (const [error, kind] of [[new ProviderError('no', {status: 401, billed: false}), 'release'], [new ProviderError('down', {status: 500, retryable: true}), 'commit']]) {
    const money = account();
    const result = await run(router([], (id) => (id === 'id-small' ? error : good), {}), {reserve: money.reserve});
    assert.equal(money.log[1][0], kind);
    assert.equal(money.state.held, 0);
    assert.equal(result.usage.unconfirmedUsd > 0, kind === 'commit');
  }
});

test('without credits, or without the reservation an application requires, nothing is called', async () => {
  const asked = [];
  const broke = await run(router(asked), {reserve: account(0).reserve});
  assert.match(broke.explanation, /BRAIN_CREDITS/);
  const required = await run(router(asked, undefined, {}, {requireReservation: true}));
  assert.match(required.explanation, /reservation is required/);
  const byEnv = await run(router(asked), {env: {DRISHYAFORGE_BRAIN_REQUIRE_RESERVATION: 'yes'}});
  assert.match(byEnv.explanation, /reservation is required/);
  assert.deepEqual(asked, []);
});

test('cancelling while a reservation is pending calls nothing and gives the late reservation back', async () => {
  const asked = [], controller = new AbortController();
  let grant, released = false;
  const pending = run(router(asked), {signal: controller.signal, reserve: () => new Promise((resolve) => { grant = resolve; })});
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, {code: 'CANCELLED'});
  grant({commit: () => {}, release: () => { released = true; }});
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([asked, released], [[], true]);
});

test('a remote model with no known price is never called', async () => {
  const provider = mockProvider(['{}'], {remote: true});
  const result = await planRequest({project: {doc: doc()}, request: 'make scene 1 shorter', provider, env: {}});
  assert.match(result.explanation, /price .* unknown/);
  assert.equal(provider.calls.length, 0);
});

test('daily and per-project limits hold across requests, and zero means zero', async () => {
  const asked = [], state = memoryState();
  const r = router(asked, undefined, {budget: {perProjectDayUsd: 0.001}}, {state});
  await run(r);
  assert.ok(spentToday(state.read(), {key: 'p1'}).projectUsd > 0);
  const tight = router(asked, undefined, {budget: {perDayUsd: 0.0001}}, {state});
  assert.match((await run(tight)).explanation, /BRAIN_BUDGET/);
  assert.equal(asked.length, 1);
  assert.equal(limitsFromEnv({DRISHYAFORGE_BRAIN_MAX_COST_USD: '0'}).maxCostUsd, 0);
  assert.equal(limitsFromEnv({DRISHYAFORGE_BRAIN_MAX_COST_USD: 'lots'}).maxCostUsd, 0);
  assert.equal(limitsFromEnv({}).maxCostUsd, 0.05);
});

test('processes sharing a state file cannot reserve past the limit', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-state-'));
  try {
    const file = path.join(dir, 'state.json');
    const script = `import {fileState, reserve} from ${JSON.stringify(new URL('../engine/brain/state.mjs', import.meta.url).href)};
      let held = 0;
      for (let i = 0; i < 10; i++) { try { reserve(fileState(${JSON.stringify(file)}), {usd: 1, limits: {perDayUsd: 7}}); held++; } catch (e) { if (e.code !== 'BRAIN_BUDGET') throw e; } }
      process.stdout.write(String(held));`;
    const child = () => new Promise((resolve, reject) => {
      const p = spawn(process.execPath, ['--input-type=module', '-e', script]);
      let out = '';
      p.stdout.on('data', (d) => { out += d; });
      p.on('close', (code) => (code ? reject(new Error(`exit ${code}`)) : resolve(Number(out))));
    });
    const counts = await Promise.all([child(), child(), child()]);
    assert.equal(counts.reduce((a, b) => a + b), 7);
    assert.equal(spentToday(fileState(file).read()).totalUsd, 7);
    writeFileSync(file, '{broken');
    assert.throws(() => reserve(fileState(file), {usd: 1, limits: {perDayUsd: 7}}), {code: 'BRAIN_STATE'});
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('a refusal or cut-off answer goes to another model, never twice to the same one', async () => {
  for (const reply of [{text: '', finishReason: 'content_filter'}, {text: good, finishReason: 'length'}]) {
    const asked = [];
    const result = await run(router(asked, (id) => (id === 'id-small' ? reply : good)));
    assert.deepEqual(asked, ['id-small', 'id-medium']);
    assert.equal(result.provider, 'vendor:id-medium');
  }
  const only = mockProvider([good]);
  only.complete = async () => { only.calls.push(1); return {text: '', refusal: 'no'}; };
  const result = await planRequest({project: {doc: doc()}, request: 'make scene 1 shorter', provider: only, env: {}});
  assert.match(result.explanation, /BRAIN_REFUSED/);
  assert.equal(only.calls.length, 1);
});

test('an unsure answer is checked by a stronger model, and kept if that cannot be paid for', async () => {
  const reply = (confidence) => JSON.stringify({ops, confidence});
  const asked = [];
  const result = await run(router(asked, (id) => reply(id === 'id-small' ? 0.2 : 0.9), {minConfidence: 0.5}));
  assert.deepEqual(asked, ['id-small', 'id-medium']);
  assert.equal(result.confidence, 0.9);
  const again = [];
  const kept = await run(router(again, () => reply(0.2), {minConfidence: 0.5}), {reserve: account(0.001).reserve});
  assert.deepEqual(again, ['id-small']);
  assert.equal(kept.provider, 'vendor:id-small');
});

test('a failing provider is paused, then tried again', async () => {
  let now = 1_000_000;
  const state = memoryState();
  const r = router([], undefined, {breaker: {cooldownMs: 1000}}, {state, now: () => now});
  for (let i = 0; i < 3; i++) record(state, {provider: 'vendor', model: 'id-small', outcome: 'error', retryable: true, now, breaker: r.breaker});
  assert.equal(r.select({capabilities: ['json']}).chain.length, 0);
  assert.equal(r.select({capabilities: ['json']}).skipped[0].reason, 'provider paused after repeated failures');
  now += 1001;
  assert.equal(r.select({capabilities: ['json']}).chain.length, 3);
});

test('a record of failures changes the order but never the quality floor', () => {
  const state = memoryState();
  const r = router([], undefined, {floors: {standard: 3}}, {state});
  const names = (options) => r.select({capabilities: ['json'], inputTokens: 1000, maxOutputTokens: 500, ...options}).chain.map((s) => s.name);
  assert.deepEqual(names(), ['medium', 'large']);
  for (let i = 0; i < 12; i++) record(state, {provider: 'vendor', model: 'id-medium', outcome: 'invalid'});
  assert.deepEqual(names(), ['large', 'medium']);
  assert.deepEqual(names({policy: {objective: 'quality'}}), ['large', 'medium']);
  assert.throws(() => names({policy: {objective: 'cheapest'}}), {code: 'BRAIN_CONFIG'});
});

test('pictures need a model that reads them', () => {
  const seeing = {...model('seeing', 2, 1), modalities: {input: ['text', 'image'], output: ['text']}};
  const r = router([], undefined, {models: [...MODELS, seeing]});
  assert.deepEqual(r.select({modalities: ['text', 'image'], images: 2}).chain.map((s) => s.name), ['seeing']);
  assert.equal(r.select({outputModalities: ['image']}).chain.length, 0);
});

test('a dry run says which model and why without calling or holding anything', () => {
  const asked = [], state = memoryState();
  const told = explainRoute({project: {id: 'p1', doc: doc()}, request: 'make scene 1 shorter', router: router(asked, undefined, {}, {state}), env: {}});
  assert.equal(told.chosen, 'vendor:id-small');
  assert.match(told.reason, /objective "economy"/);
  assert.equal(told.spentToday.totalUsd, 0);
  assert.deepEqual(asked, []);
});

test('the adapter reports why an answer ended and whether a failure can have been billed', async () => {
  const answer = (status, body) => httpProvider({id: 'x', baseUrl: 'http://127.0.0.1:1/v1', model: 'm', fetchImpl: async () => ({ok: status === 200, status, headers: new Map(), text: async () => JSON.stringify(body)})})
    .complete({messages: [], maxOutputTokens: 1});
  assert.equal((await answer(200, {choices: [{finish_reason: 'length', message: {content: 'x'}}]})).finishReason, 'length');
  await assert.rejects(answer(429, {}), (e) => e.billed === false);
  await assert.rejects(answer(503, {}), (e) => e.billed === undefined);
  await assert.rejects(answer(200, {error: {code: 429}}), (e) => e.billed === undefined);
});

test('the model list is fetched only with consent, and changes prices but not judgements', async () => {
  let calls = 0;
  const fetchImpl = async (url, options) => {
    calls++;
    assert.match(url, /^https:\/\/openrouter\.ai\/api\/v1\/models\?/);
    assert.deepEqual(options.headers, {});
    return {ok: true, status: 200, text: async () => JSON.stringify({data: [{id: 'a/one', context_length: 64000, pricing: {prompt: '0.000002', completion: '0.00001'}, supported_parameters: ['response_format'], architecture: {input_modalities: ['text', 'image'], output_modalities: ['text']}}, {id: 'a/auto', pricing: {prompt: '-1', completion: '-1'}}]})};
  };
  await assert.rejects(fetchOpenRouterModels({fetchImpl}), {code: 'BRAIN_CONSENT'});
  assert.equal(calls, 0);
  const data = await fetchOpenRouterModels({consent: REFRESH_CONSENT, fetchImpl});
  const config = JSON.parse(readFileSync(new URL('../config/brain.example.json', import.meta.url), 'utf8'));
  createRouter(config, {env: {}});
  config.models = [{...config.models[0], model: 'a/one'}, {...config.models[0], name: 'auto', model: 'a/auto'}, {...config.models[0], name: 'gone', model: 'a/gone'}];
  const {config: next, changes, warnings} = refreshRegistry(config, data);
  assert.deepEqual(next.models[0].price, {prompt: 2, completion: 10});
  assert.equal(next.models[0].quality, config.models[0].quality);
  assert.equal(next.models[0].contextTokens, 64000);
  assert.deepEqual(next.models[1].price, config.models[1].price);
  assert.ok(changes.every((c) => c.field !== 'quality'));
  assert.deepEqual(warnings.map((w) => w.name), ['auto', 'gone']);
});
