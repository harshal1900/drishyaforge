// Model providers. The interface is small on purpose:
//   {id, model(task), remote, consent, maxPrice?, complete({messages, task, maxOutputTokens, signal, model?, extraBody?})
//      -> {text, finishReason?, refusal?, usage: {inputTokens, outputTokens, costUsd?}}}
// An error may carry `billed: false` when the endpoint certainly did no chargeable work.
// `model` and `extraBody` are set by the router (router.mjs), which picks a model per request.
// The HTTP adapter speaks the OpenAI-style chat completions protocol used by OpenRouter, several direct
// APIs and local model servers. Nothing is enabled unless a model and, for remote calls, consent are configured.
import {EngineError} from '../schema.mjs';

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1';
export const CONSENT = 'send-project-text';
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);
const MAX_RESPONSE_CHARS = 1_000_000;
// Answers that reject a request before any generation. Timeouts and server errors may still be billed.
const UNBILLED = new Set([400, 401, 402, 403, 404, 413, 422, 429]);

export class ProviderError extends Error {
  constructor(message, {status, retryable = false, retryAfterMs, billed} = {}) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
    if (billed === false) this.billed = false;
  }
}

export const httpProvider = ({id, baseUrl, credential, model, models = {}, remote = true, consent = false, maxPrice, extraBody = {}, fetchImpl = globalThis.fetch}) => {
  const url = new URL(`${baseUrl.replace(/\/+$/, '')}/chat/completions`);
  const local = LOOPBACK.has(url.hostname);
  if (url.username || url.password || (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
    throw new EngineError('BRAIN_CONFIG', 'the model endpoint must use https (plain http only on this machine) and hold no credentials');
  }
  return {
    id, remote: remote && !local, consent, maxPrice,
    model: (task) => models[task] || model,
    async complete({messages, task, maxOutputTokens, signal, model: chosen, extraBody: extra = {}}) {
      let response, body;
      try {
        response = await fetchImpl(url.href, {
          method: 'POST', signal, redirect: 'error', // a redirect must not carry the key or the data elsewhere
          headers: {'content-type': 'application/json', ...(credential ? {authorization: `Bearer ${credential}`} : {})},
          body: JSON.stringify({model: chosen ?? (models[task] || model), messages, max_tokens: maxOutputTokens, temperature: 0.2, response_format: {type: 'json_object'}, ...extraBody, ...extra}),
        });
        body = await response.text();
      } catch (error) {
        if (signal?.aborted) throw error;
        throw new ProviderError('the model endpoint could not be reached', {retryable: true});
      }
      // Never put the response body in an error: it can echo the request or account details.
      const after = Number(response.headers?.get?.('retry-after'));
      const failure = (status, billed) => new ProviderError(`the model endpoint answered ${status}`, {status, billed, retryable: RETRYABLE.has(status), retryAfterMs: after > 0 ? after * 1000 : undefined});
      if (!response.ok) throw failure(response.status, !UNBILLED.has(response.status));
      if (body.length > MAX_RESPONSE_CHARS) throw new ProviderError('the model response is too large');
      let data;
      try { data = JSON.parse(body); } catch { throw new ProviderError('the model response is not JSON', {retryable: true}); }
      const failed = data.error ?? data.choices?.[0]?.error; // errors can arrive with status 200
      if (failed) throw failure(Number(failed.code) || 502);
      return {
        text: data.choices?.[0]?.message?.content,
        finishReason: data.choices?.[0]?.finish_reason ?? undefined,
        refusal: data.choices?.[0]?.message?.refusal || undefined,
        usage: {inputTokens: data.usage?.prompt_tokens ?? 0, outputTokens: data.usage?.completion_tokens ?? 0, costUsd: data.usage?.cost},
      };
    },
  };
};

const positive = (value) => (Number(value) > 0 && Number.isFinite(Number(value)) ? Number(value) : undefined);
/** A spending limit: 0 is a real limit, and a value that was set but cannot be read allows nothing. */
const limit = (value) => (value === undefined || value === '' ? undefined : Number(value) >= 0 && Number.isFinite(Number(value)) ? Number(value) : 0);

export const DEFAULT_MAX_COST_USD = 0.05;

/** Limits for one planning request. */
export const limitsFromEnv = (env = {}) => ({
  timeoutMs: positive(env.DRISHYAFORGE_BRAIN_TIMEOUT_MS) ?? 60_000,
  maxInputTokens: positive(env.DRISHYAFORGE_BRAIN_MAX_INPUT_TOKENS) ?? 30_000,
  maxOutputTokens: positive(env.DRISHYAFORGE_BRAIN_MAX_OUTPUT_TOKENS) ?? 4_000,
  maxCostUsd: limit(env.DRISHYAFORGE_BRAIN_MAX_COST_USD) ?? DEFAULT_MAX_COST_USD,
  maxRetries: 2,
});

/** Daily limits, in USD. Absent means no daily limit. */
export const budgetFromEnv = (env = {}) => {
  const perDayUsd = limit(env.DRISHYAFORGE_BRAIN_MAX_DAY_USD), perProjectDayUsd = limit(env.DRISHYAFORGE_BRAIN_MAX_PROJECT_DAY_USD);
  return {...(perDayUsd === undefined ? {} : {perDayUsd}), ...(perProjectDayUsd === undefined ? {} : {perProjectDayUsd})};
};

/** The configured provider, or null (offline). Missing key, model, consent or price ceiling all mean offline. */
export const providerFromEnv = (env = process.env, {fetchImpl} = {}) => {
  const kind = env.DRISHYAFORGE_BRAIN_PROVIDER;
  const model = env.DRISHYAFORGE_BRAIN_MODEL;
  if (!model || !['openrouter', 'direct', 'local'].includes(kind)) return null;
  const consent = env.DRISHYAFORGE_BRAIN_CONSENT === CONSENT;
  const models = {storyboard: env.DRISHYAFORGE_BRAIN_MODEL_STORYBOARD, edit: env.DRISHYAFORGE_BRAIN_MODEL_EDIT, review: env.DRISHYAFORGE_BRAIN_MODEL_REVIEW};
  // The price per million tokens. OpenRouter enforces it; for a direct API it is what the estimate uses.
  const prompt = positive(env.DRISHYAFORGE_BRAIN_MAX_PRICE_PROMPT), completion = positive(env.DRISHYAFORGE_BRAIN_MAX_PRICE_COMPLETION);
  const price = prompt && completion ? {prompt, completion} : undefined;
  const common = {model, models, consent, fetchImpl};
  if (kind === 'local') {
    const provider = env.DRISHYAFORGE_BRAIN_BASE_URL && httpProvider({...common, id: 'local', baseUrl: env.DRISHYAFORGE_BRAIN_BASE_URL});
    // "local" must really be this machine, otherwise it would skip consent.
    return provider && !provider.remote ? {...provider, consent: true} : null;
  }
  if (!consent) return null;
  if (kind === 'direct') {
    const {DRISHYAFORGE_BRAIN_BASE_URL: baseUrl, DRISHYAFORGE_BRAIN_API_KEY: credential} = env;
    return baseUrl && credential ? httpProvider({...common, id: 'direct', baseUrl, credential, maxPrice: price}) : null;
  }
  if (!env.OPENROUTER_API_KEY || !price) return null;
  return httpProvider({
    ...common, id: 'openrouter', baseUrl: OPENROUTER_URL, credential: env.OPENROUTER_API_KEY, maxPrice: price,
    // Price ceiling in USD per million tokens, and only hosts that do not keep or train on the data.
    extraBody: {provider: {max_price: price, data_collection: 'deny'}},
  });
};

/** For tests: returns the given replies in order. A reply may be a string, an object, an Error or a function. */
export const mockProvider = (replies, {remote = false} = {}) => {
  const calls = [];
  let next = 0;
  return {
    id: 'mock', remote, consent: true, calls, model: () => 'mock-model',
    async complete(input) {
      calls.push(input);
      let reply = replies[Math.min(next++, replies.length - 1)];
      if (typeof reply === 'function') reply = await reply(input);
      if (reply instanceof Error) throw reply;
      return {text: typeof reply === 'string' ? reply : JSON.stringify(reply), usage: {inputTokens: 100, outputTokens: 50, costUsd: 0}};
    },
  };
};
