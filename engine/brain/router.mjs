// Chooses which configured model plans a request. No model is built in: the registry comes from the person's
// own file or an embedding application. Keys are read from the environment, never from the file.
// Details and an example: docs/AI_BRAIN.md.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {EngineError} from '../schema.mjs';
import {budgetFromEnv, CONSENT, httpProvider, OPENROUTER_URL} from './providers.mjs';
import {OBJECTIVES, scoreCandidates, unreliable, WEIGHT_NAMES} from './scoring.mjs';
import {BREAKER, circuitOpen, memoryState, modelKey} from './state.mjs';

export const LATENCY = ['fast', 'standard', 'slow'];
export const COMPLEXITY = ['simple', 'standard', 'complex'];
const KINDS = ['openrouter', 'direct', 'local'];
const MODEL_KEYS = ['name', 'provider', 'model', 'quality', 'latency', 'contextTokens', 'price', 'capabilities', 'modalities'];

const CONFIG_KEYS = ['providers', 'models', 'primary', 'floors', 'cache', 'objective', 'weights', 'budget', 'breaker', 'minConfidence'];
export const IMAGE_TOKENS = 1_500; // a deliberately high guess for one picture

const bad = (message) => { throw new EngineError('BRAIN_CONFIG', message); };
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const tier = (v) => Number.isInteger(v) && v >= 1 && v <= 5;
const amount = (v) => Number.isFinite(v) && v >= 0;
const strings = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string' && s);

/**
 * What kind of request this is. A rule of thumb, used only to apply the configured quality floor.
 * `images` is how many pictures will be sent with it, which needs a model that reads pictures.
 */
export const classifyTask = ({request, doc, images = 0}) => {
  const task = doc.timeline.scenes.length ? 'edit' : 'storyboard';
  const words = request.split(/\s+/).filter(Boolean).length;
  const scenes = doc.timeline.scenes.length;
  const complexity = words > (task === 'edit' ? 80 : 150) || scenes > 30 ? 'complex'
    : task === 'edit' && words <= 12 && scenes <= 10 && !/[;,\n]|\b(and|then)\b/i.test(request) ? 'simple' : 'standard';
  return {task, complexity, capabilities: ['json'], modalities: images ? ['text', 'image'] : ['text'], images};
};

/** A small in-process response cache: oldest entry out first. */
export const memoryCache = (entries = 100) => {
  const map = new Map();
  return {
    get: (key) => map.get(key),
    set: (key, value) => {
      map.delete(key);
      map.set(key, value);
      if (map.size > entries) map.delete(map.keys().next().value);
    },
  };
};
export const cacheKey = (input) => createHash('sha256').update(JSON.stringify(input)).digest('hex');

const checkModel = (entry, i, providers) => {
  const at = `models[${i}]`;
  if (!isObject(entry)) bad(`${at} must be an object`);
  const extra = Object.keys(entry).find((k) => !MODEL_KEYS.includes(k));
  if (extra) bad(`${at} has unknown field "${extra}"`);
  if (typeof entry.name !== 'string' || !entry.name) bad(`${at} needs a name`);
  if (typeof entry.model !== 'string' || !entry.model) bad(`${at} needs a model id`);
  if (!providers.has(entry.provider)) bad(`${at} names an unknown provider`);
  if (!tier(entry.quality)) bad(`${at}.quality must be a tier from 1 to 5`);
  if (entry.latency !== undefined && !LATENCY.includes(entry.latency)) bad(`${at}.latency must be one of: ${LATENCY.join(', ')}`);
  if (entry.contextTokens !== undefined && !(entry.contextTokens > 0)) bad(`${at}.contextTokens must be a positive number`);
  if (entry.price !== undefined && !(amount(entry.price?.prompt) && amount(entry.price?.completion))) bad(`${at}.price needs prompt and completion in USD per million tokens`);
  for (const key of ['request', 'image']) if (entry.price?.[key] !== undefined && !amount(entry.price[key])) bad(`${at}.price.${key} must be a number of at least 0`);
  if (!strings(entry.capabilities ?? [])) bad(`${at}.capabilities must be a list of words`);
  const {input = ['text'], output = ['text']} = entry.modalities ?? {};
  if (!strings(input) || !strings(output)) bad(`${at}.modalities must list input and output kinds`);
  return {latency: 'standard', ...entry, capabilities: entry.capabilities ?? [], modalities: {input, output}};
};

const checkObjective = (at, {objective, weights, minConfidence}) => {
  if (objective !== undefined && !Object.hasOwn(OBJECTIVES, objective)) bad(`${at}.objective must be one of: ${Object.keys(OBJECTIVES).join(', ')}`);
  if (weights !== undefined && !(isObject(weights) && Object.entries(weights).every(([k, v]) => WEIGHT_NAMES.includes(k) && amount(v)))) bad(`${at}.weights may set ${WEIGHT_NAMES.join(', ')} to numbers of at least 0`);
  if (minConfidence !== undefined && !(amount(minConfidence) && minConfidence <= 1)) bad(`${at}.minConfidence must be from 0 to 1`);
};

const checkPolicy = (policy) => {
  if (!isObject(policy)) bad('policy must be an object');
  for (const key of ['maxCostUsd', 'remainingUsd']) if (policy[key] !== undefined && !amount(policy[key])) bad(`policy.${key} must be a number of at least 0`);
  for (const key of ['preferredTier', 'minTier']) if (policy[key] !== undefined && !tier(policy[key])) bad(`policy.${key} must be a tier from 1 to 5`);
  for (const key of ['allowedModels', 'prefer']) if (policy[key] !== undefined && !strings(policy[key])) bad(`policy.${key} must be a list of names`);
  checkObjective('policy', policy);
  return policy;
};

/**
 * `config`: {providers: {id: {kind, baseUrl?, keyEnv?}}, models: [...], primary?, floors?: {simple, standard, complex}}.
 * `env` supplies the keys, so an application can pass one person's own key. Remote models need `consent`.
 * `providers` replaces or adds ready-made adapters (other protocols, tests).
 * `state` (memoryState or fileState) holds daily spend, outcome statistics and the circuit breaker.
 * `reserve` and `requireReservation`: see planRequest.
 */
export const createRouter = (config, {env = process.env, consent = env.DRISHYAFORGE_BRAIN_CONSENT === CONSENT, fetchImpl, providers: ready = {}, cache, state = memoryState(), reserve, requireReservation = false, now = Date.now} = {}) => {
  if (!isObject(config) || !isObject(config.providers ?? {}) || !Array.isArray(config.models)) bad('the model config needs providers and a models list');
  const unknown = Object.keys(config).find((k) => !CONFIG_KEYS.includes(k));
  if (unknown) bad(`the model config has unknown field "${unknown}"`);
  checkObjective('config', config);
  const budget = config.budget ?? {};
  if (!isObject(budget) || !Object.entries(budget).every(([k, v]) => ['perRequestUsd', 'perDayUsd', 'perProjectDayUsd'].includes(k) && amount(v))) bad('budget may set perRequestUsd, perDayUsd and perProjectDayUsd');
  const breaker = {...BREAKER, ...config.breaker};
  if (!Object.entries(breaker).every(([k, v]) => Object.hasOwn(BREAKER, k) && v > 0 && Number.isFinite(v))) bad('breaker may set threshold, cooldownMs and maxCooldownMs to positive numbers');
  // The lower of the file's and the environment's limit applies.
  const limits = {...budget};
  for (const [k, v] of Object.entries(budgetFromEnv(env))) limits[k] = Math.min(v, limits[k] ?? Infinity);
  const providers = new Map(Object.entries(ready));
  for (const [id, p] of Object.entries(config.providers ?? {})) {
    if (providers.has(id)) continue;
    if (!isObject(p) || !KINDS.includes(p.kind)) bad(`provider "${id}" needs a kind: ${KINDS.join(', ')}`);
    if (Object.keys(p).some((k) => !['kind', 'baseUrl', 'keyEnv'].includes(k))) bad(`provider "${id}" may hold only kind, baseUrl and keyEnv; put keys in the environment`);
    const keyEnv = p.keyEnv ?? (p.kind === 'openrouter' ? 'OPENROUTER_API_KEY' : undefined);
    const credential = keyEnv ? env[keyEnv] : undefined;
    const baseUrl = p.kind === 'openrouter' ? OPENROUTER_URL : p.baseUrl;
    if (!baseUrl) bad(`provider "${id}" needs a baseUrl`);
    const local = p.kind === 'local';
    const adapter = httpProvider({id, baseUrl, credential, model: undefined, consent: local || consent, fetchImpl});
    // "local" must really be this machine, otherwise it would skip consent.
    if (local && adapter.remote) bad(`provider "${id}" is called local but is not on this machine`);
    providers.set(id, {...adapter, kind: p.kind, missingKey: !local && !credential});
  }
  const models = config.models.map((entry, i) => checkModel(entry, i, providers));
  if (new Set(models.map((m) => m.name)).size !== models.length) bad('model names must be unique');
  const floors = config.floors ?? {};
  for (const [key, value] of Object.entries(floors)) if (!COMPLEXITY.includes(key) || !tier(value)) bad('floors map simple, standard or complex to a tier from 1 to 5');
  if (config.primary !== undefined && !providers.has(config.primary)) bad('primary names an unknown provider');

  /** Why a model cannot be used at all, before any request is considered. */
  const unusable = (m) => {
    const p = providers.get(m.provider);
    if (p.missingKey) return 'no key';
    if (p.remote && !p.consent) return 'no consent';
    if (p.remote && !m.price) return 'no price for a remote model';
    return null;
  };

  /**
   * The fallback chain for one request, best first, and why each other model was left out.
   * First the hard rules (consent, price, capabilities, input and output kinds, context, quality floor, budget,
   * circuit breaker). What is left is ordered: the primary provider; then closeness to a preferred tier if one is
   * given; then the weighted score (scoring.mjs). Mostly failing models go last.
   */
  const select = ({complexity = 'standard', capabilities = [], modalities = ['text'], outputModalities = ['text'], images = 0, inputTokens = 0, maxOutputTokens = 0, policy = {}, maxCostUsd = Infinity} = {}) => {
    checkPolicy(policy);
    const floor = Math.max(floors[complexity] ?? 0, policy.minTier ?? 0);
    const cap = Math.min(policy.maxCostUsd ?? maxCostUsd, policy.remainingUsd ?? Infinity, budget.perRequestUsd ?? Infinity);
    // Without a floor or preference nothing says a cheap model is good enough, so quality leads.
    const objective = policy.objective ?? config.objective ?? (policy.preferredTier !== undefined || floor > 0 ? 'economy' : 'quality');
    const weights = {...OBJECTIVES[objective], ...config.weights, ...policy.weights};
    const known = state.read(), at = now();
    const tokens = inputTokens + images * IMAGE_TOKENS;
    const usable = [], skipped = [];
    for (const m of models) {
      const {prompt = 0, completion = 0, request = 0, image = 0} = m.price ?? {};
      const estimateUsd = (tokens * prompt + maxOutputTokens * completion) / 1e6 + request + images * image;
      const reason = unusable(m)
        ?? (policy.allowedModels && !policy.allowedModels.includes(m.name) ? 'not allowed by policy' : null)
        ?? (!capabilities.every((c) => m.capabilities.includes(c)) ? 'missing a capability' : null)
        ?? (!modalities.every((k) => m.modalities.input.includes(k)) ? 'missing an input kind' : null)
        ?? (!outputModalities.every((k) => m.modalities.output.includes(k)) ? 'missing an output kind' : null)
        ?? (m.contextTokens && tokens + maxOutputTokens > m.contextTokens ? 'context too short' : null)
        ?? (m.quality < floor ? 'below the quality floor' : null)
        ?? (estimateUsd > cap ? 'over budget' : null)
        ?? (circuitOpen(known, m.provider, at) ? 'provider paused after repeated failures' : null);
      if (reason) { skipped.push({name: m.name, reason}); continue; }
      usable.push({m, estimateUsd, stats: known.models[modelKey(m.provider, m.model)]});
    }
    const scores = scoreCandidates(usable.map(({m, estimateUsd, stats}) => ({quality: m.quality, latency: m.latency, capabilities: m.capabilities, estimateUsd, stats})), {weights, prefer: policy.prefer});
    const chain = usable.map(({m, estimateUsd, stats}, i) => {
      const provider = providers.get(m.provider);
      return {
        name: m.name, provider, model: m.model, quality: m.quality, latency: m.latency, contextTokens: m.contextTokens, price: m.price, estimateUsd,
        score: scores[i].score, parts: scores[i].parts, demoted: unreliable(stats), calls: stats?.calls ?? 0,
        // OpenRouter enforces the ceiling itself, and only uses hosts that do not keep or train on the data.
        extraBody: provider.kind === 'openrouter' && m.price ? {provider: {max_price: m.price, data_collection: 'deny'}} : undefined,
      };
    });
    const rank = (s) => [
      s.demoted ? 1 : 0,
      config.primary && s.provider.id !== config.primary ? 1 : 0,
      policy.preferredTier === undefined ? 0 : Math.abs(s.quality - policy.preferredTier),
      -s.score,
      LATENCY.indexOf(s.latency),
      -s.quality,
      s.estimateUsd,
    ];
    chain.sort((a, b) => { const x = rank(a), y = rank(b); const i = x.findIndex((v, j) => v !== y[j]); return i < 0 ? 0 : x[i] - y[i]; });
    return {chain, skipped, objective, weights, floor};
  };

  return {
    select,
    state, reserve, requireReservation, breaker, limits, minConfidence: config.minConfidence,
    requestCapUsd: budget.perRequestUsd,
    cache: cache ?? (config.cache ? memoryCache() : undefined),
    models: () => {
      const known = state.read();
      return models.map((m) => ({...m, usable: !unusable(m), reason: unusable(m) ?? undefined, stats: known.models[modelKey(m.provider, m.model)], paused: circuitOpen(known, m.provider, now()) || undefined}));
    },
    status: () => {
      const usable = models.filter((m) => !unusable(m));
      if (usable.length) return {id: 'router', remote: usable.some((m) => providers.get(m.provider).remote), configured: true};
      const waiting = models.some((m) => providers.get(m.provider).remote);
      return {id: waiting ? 'router' : 'offline', remote: waiting, configured: !waiting};
    },
  };
};

export const loadRouterConfig = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (error) {
    // The parser's message can quote the file, so it is not passed on.
    return bad(error.code === 'ENOENT' ? 'the model config file does not exist' : 'the model config file cannot be read as JSON');
  }
};
