// Brings the prices and limits of OpenRouter models in a router config up to date from its public model list.
// Only on an explicit command: nothing else calls this. It never adds a model or changes a quality tier, since a
// list of prices says nothing about how good a model is. Shapes read from the public docs on 2026-12-23
// (docs/AI_BRAIN.md).
import {EngineError} from '../schema.mjs';
import {OPENROUTER_URL} from './providers.mjs';

export const REFRESH_CONSENT = 'fetch-model-list';
const MAX_CHARS = 20_000_000;

/** GET /models. The request holds no project data; a key is sent only if the caller passes one. */
export const fetchOpenRouterModels = async ({consent, credential, fetchImpl = globalThis.fetch, signal = AbortSignal.timeout(30_000)} = {}) => {
  if (consent !== REFRESH_CONSENT) throw new EngineError('BRAIN_CONSENT', 'fetching the model list needs consent');
  let response, body;
  try {
    response = await fetchImpl(`${OPENROUTER_URL}/models?output_modalities=all`, {signal, redirect: 'error', headers: credential ? {authorization: `Bearer ${credential}`} : {}});
    body = await response.text();
  } catch { throw new EngineError('BRAIN_PROVIDER', 'the model list could not be fetched'); }
  if (!response.ok) throw new EngineError('BRAIN_PROVIDER', `the model list request was answered ${response.status}`);
  let data;
  try { data = body.length > MAX_CHARS ? undefined : JSON.parse(body).data; } catch { data = undefined; }
  if (!Array.isArray(data)) throw new EngineError('BRAIN_PROVIDER', 'the model list is not in the expected form');
  return data;
};

/** OpenRouter prices are strings in USD per token (per request and per image for those); "-1" means no fixed price. */
const usd = (value, scale = 1) => (value !== undefined && value !== null && value !== '' && Number(value) >= 0 ? Number((Number(value) * scale).toPrecision(12)) : undefined);
const words = (list) => (Array.isArray(list) ? list.filter((s) => typeof s === 'string' && /^[a-z]{1,20}$/.test(s)) : []);

const describe = (entry) => {
  const prompt = usd(entry.pricing?.prompt, 1e6), completion = usd(entry.pricing?.completion, 1e6);
  const request = usd(entry.pricing?.request), image = usd(entry.pricing?.image);
  const input = words(entry.architecture?.input_modalities), output = words(entry.architecture?.output_modalities);
  return {
    price: prompt === undefined || completion === undefined ? undefined : {prompt, completion, ...(request ? {request} : {}), ...(image ? {image} : {})},
    contextTokens: entry.context_length > 0 ? entry.context_length : undefined,
    modalities: input.length && output.length ? {input, output} : undefined,
    json: Array.isArray(entry.supported_parameters) ? entry.supported_parameters.includes('response_format') : undefined,
    expires: typeof entry.expiration_date === 'string' ? entry.expiration_date.slice(0, 10) : undefined,
  };
};

/**
 * Returns {config, changes, warnings} without changing the input. `changes` lists every altered field, so that a
 * person can see a price rise before writing it.
 */
export const refreshRegistry = (config, data) => {
  const listed = new Map(data.filter((e) => typeof e?.id === 'string').map((e) => [e.id, e]));
  const next = structuredClone(config);
  const changes = [], warnings = [];
  for (const model of next.models ?? []) {
    if (next.providers?.[model.provider]?.kind !== 'openrouter') continue;
    const entry = listed.get(model.model);
    if (!entry) { warnings.push({name: model.name, warning: 'not in the list'}); continue; }
    const found = describe(entry);
    const change = (field, value) => {
      if (value === undefined || JSON.stringify(model[field]) === JSON.stringify(value)) return;
      changes.push({name: model.name, field, from: model[field], to: value});
      model[field] = value;
    };
    if (!found.price) warnings.push({name: model.name, warning: 'no fixed price listed; the old price was kept'});
    change('price', found.price);
    change('contextTokens', found.contextTokens);
    change('modalities', found.modalities);
    const had = (model.capabilities ?? []).includes('json');
    if (found.json !== undefined && found.json !== had) change('capabilities', found.json ? ['json', ...(model.capabilities ?? [])] : model.capabilities.filter((c) => c !== 'json'));
    if (found.expires) warnings.push({name: model.name, warning: `listed for removal on ${found.expires}`});
  }
  return {config: next, changes, warnings};
};
