// Model selection, fallback, budgets and caching. Every model is a fake; nothing leaves this process.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {classifyTask, createRouter, memoryCache, planRequest} from '../engine/brain/index.mjs';
import {ProviderError} from '../engine/brain/providers.mjs';
import {providerStatus} from '../engine/brain/index.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const doc = () => {
  const d = emptyDocument();
  d.timeline.scenes = [{id: 's1', duration: 6, layers: [], narration: []}];
  return d;
};
const good = JSON.stringify({ops: [{op: 'updateScene', sceneId: 's1', changes: {duration: 3}}]});
/** An adapter that answers from `script(modelId)` and records which models were asked. */
const fake = (asked, script = () => good) => ({
  id: 'vendor', remote: true, consent: true, model: () => undefined,
  async complete({model}) {
    asked.push(model);
    const reply = script(model);
    if (reply instanceof Error) throw reply;
    return {text: reply, usage: {inputTokens: 1000, outputTokens: 100}};
  },
});
const model = (name, quality, prompt, extra = {}) => ({name, provider: 'vendor', model: `id-${name}`, quality, price: {prompt, completion: prompt}, capabilities: ['json'], contextTokens: 100_000, ...extra});
const MODELS = [model('small', 1, 0.1), model('medium', 3, 1), model('large', 5, 5)];
const router = (asked, script, config = {}) => createRouter({models: MODELS, floors: {simple: 1, standard: 3, complex: 5}, ...config}, {env: {}, providers: {vendor: fake(asked, script)}});
const run = (r, extra = {}) => planRequest({project: {doc: doc()}, request: 'make scene 1 shorter', router: r, env: {}, ...extra});

test('a task is classified and the quality floor, not price alone, decides', async () => {
  assert.equal(classifyTask({request: 'make scene 1 shorter', doc: doc()}).complexity, 'simple');
  assert.equal(classifyTask({request: 'make it shorter and warmer', doc: doc()}).complexity, 'standard');
  const names = (r, options) => r.select({capabilities: ['json'], inputTokens: 1000, maxOutputTokens: 500, ...options}).chain.map((s) => s.name);
  assert.deepEqual(names(router([]), {complexity: 'simple'}), ['small', 'medium', 'large']);
  assert.deepEqual(names(router([]), {complexity: 'standard'}), ['medium', 'large']);
  // Without a floor nothing says a cheap model is good enough, so the best one goes first.
  assert.deepEqual(names(router([], undefined, {floors: undefined}), {complexity: 'simple'}), ['large', 'medium', 'small']);
  assert.deepEqual(names(router([]), {complexity: 'simple', policy: {preferredTier: 5}}), ['large', 'medium', 'small']);
  assert.deepEqual(names(router([]), {complexity: 'simple', policy: {allowedModels: ['medium'], minTier: 2}}), ['medium']);
});

test('cost and tokens are reported to the caller', async () => {
  const asked = [], usage = [];
  const result = await run(router(asked), {onUsage: (u) => usage.push(u)});
  assert.deepEqual(asked, ['id-small']);
  assert.equal(result.provider, 'vendor:id-small');
  assert.equal(result.usage.inputTokens, 1000);
  assert.equal(result.usage.calls[0].costSource, 'estimated');
  assert.ok(Math.abs(result.usage.costUsd - 0.00011) < 1e-9);
  assert.equal(usage[0].attempts, 1);
});

test('an invalid answer goes to a stronger model, within three calls', async () => {
  const asked = [];
  const result = await run(router(asked, (id) => (id === 'id-small' ? 'not json' : good)));
  assert.deepEqual(asked, ['id-small', 'id-medium']);
  assert.equal(result.provider, 'vendor:id-medium');
  const never = [];
  const failed = await run(router(never, () => 'not json'));
  assert.deepEqual(never, ['id-small', 'id-medium', 'id-large']);
  assert.equal(failed.provider, 'offline');
  assert.equal(failed.usage.calls.length, 3);
});

test('a model that fails is passed over', async () => {
  const asked = [];
  const result = await run(router(asked, (id) => (id === 'id-small' ? new ProviderError('no', {status: 401}) : good)));
  assert.deepEqual(asked, ['id-small', 'id-medium']);
  assert.ok(result.usage.unconfirmedUsd > 0);
});

test('budgets exclude models before anything is sent', async () => {
  const asked = [];
  const result = await run(router(asked), {policy: {remainingUsd: 0}});
  assert.equal(asked.length, 0);
  assert.equal(result.provider, 'offline');
  assert.match(result.explanation, /over budget/);
  await assert.rejects(run(router(asked), {policy: {preferredTier: 9}}), {code: 'BRAIN_CONFIG'});
});

test('identical input is answered from the cache, per scope', async () => {
  const asked = [], cache = memoryCache(), r = router(asked);
  await run(r, {cache, cacheScope: 'a'});
  const second = await run(r, {cache, cacheScope: 'a'});
  assert.equal(asked.length, 1);
  assert.equal(second.usage.cached, true);
  assert.equal(second.usage.costUsd, 0);
  await run(r, {cache, cacheScope: 'b'});
  assert.equal(asked.length, 2);
});

test('remote models need consent, a key and a price; keys stay out of the config', async () => {
  const config = {providers: {vendor: {kind: 'direct', baseUrl: 'https://api.example.invalid/v1', keyEnv: 'EXAMPLE_KEY'}, here: {kind: 'local', baseUrl: 'http://127.0.0.1:1/v1'}},
    models: [model('remote', 3, 1), {name: 'local', provider: 'here', model: 'm', quality: 2, capabilities: ['json']}]};
  const usable = (env, consent) => createRouter(config, {env, consent}).models().filter((m) => m.usable).map((m) => m.name);
  assert.deepEqual(usable({EXAMPLE_KEY: 'fake'}, false), ['local']);
  assert.deepEqual(usable({}, true), ['local']);
  assert.deepEqual(usable({EXAMPLE_KEY: 'fake'}, true), ['remote', 'local']);
  assert.throws(() => createRouter({providers: {vendor: {kind: 'direct', baseUrl: 'https://api.example.invalid/v1', apiKey: 'fake'}}, models: []}, {env: {}}), {code: 'BRAIN_CONFIG'});
  assert.throws(() => createRouter({providers: {here: {kind: 'local', baseUrl: 'https://api.example.invalid/v1'}}, models: []}, {env: {}}), {code: 'BRAIN_CONFIG'});

  const dir = mkdtempSync(path.join(tmpdir(), 'df-router-'));
  try {
    const file = path.join(dir, 'models.json');
    writeFileSync(file, JSON.stringify({providers: {vendor: config.providers.vendor}, models: [config.models[0]]}));
    const env = {DRISHYAFORGE_BRAIN_CONFIG: file, EXAMPLE_KEY: 'fake'};
    assert.deepEqual(providerStatus(env), {id: 'router', remote: true, configured: false});
    assert.deepEqual(providerStatus({...env, DRISHYAFORGE_BRAIN_CONSENT: 'send-project-text'}), {id: 'router', remote: true, configured: true});
    const plan = await planRequest({project: {doc: doc()}, request: 'make scene 1 shorter', env});
    assert.equal(plan.provider, 'offline');
    assert.match(plan.explanation, /no consent/);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
