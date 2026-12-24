// What a hosted service may show. Provider prices and usage are the operator's: only administrators, as decided by
// the server's own configuration, see them. A customer sees their own credit consumption. The engine holds no prices
// or rates for credits: the embedding application supplies every credit value. Local single-user use is unaffected.
import {EngineError} from './schema.mjs';

/** Field names that carry what a provider charges or was asked to do. */
const PRIVATE = /(?:Usd|USD)$|UsdPer|^(?:usd|price|maxPrice|pricing|providerUsage|jobUsage|providerCost|cost|usage|spent|spend|budget|budgets)$/;
/** The customer's own words and edits: a price written in a caption or a chart is theirs and is left as it is. */
const THEIRS = new Set(['doc', 'document', 'ops', 'changes', 'diff', 'props', 'brief', 'storyboard', 'segments', 'transcript']);
/** Engine and provider texts, which may quote an amount. */
const SPOKEN = new Set(['message', 'reason', 'warnings', 'problems', 'details', 'detail', 'explanation', 'error', 'log', 'logs']);
const AMOUNT = /\$\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?USD\b/g;
/** `cost: {modelUsd, revoice}` of a proposal stays, without its amounts. */
const isAccount = (key, value) => key === 'cost' && value !== null && typeof value === 'object';

export const redactText = (text) => String(text).replace(AMOUNT, '<amount>');
/** Files a customer may be sent as they are: media, and text made from their own words. A JSON file is filtered. */
export const sentAsIs = (name) => /\.(?:mp4|mov|webm|png|jpe?g|webp|gif|wav|mp3|m4a|srt|vtt|txt)$/i.test(name);

/** A copy of an answer without provider costs or usage, at any depth. */
export const redactCosts = (value) => {
  const walk = (node, key) => {
    if (typeof node === 'string') return SPOKEN.has(key) ? redactText(node) : node;
    if (Array.isArray(node)) return node.map((v) => walk(v, key));
    if (!node || typeof node !== 'object') return node;
    return Object.fromEntries(Object.entries(node)
      // A render's voice record is provider usage by service.
      .filter(([k, v]) => (!PRIVATE.test(k) || isAccount(k, v)) && !(key === 'metrics' && k === 'voice'))
      .map(([k, v]) => [k, THEIRS.has(k) ? v : walk(v, k)]));
  };
  return walk(value);
};

const amount = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
const text = (v) => (typeof v === 'string' ? v.slice(0, 100) : undefined);
const pick = (source, spec) => Object.fromEntries(Object.entries(spec).map(([k, f]) => [k, f(source?.[k])]).filter(([, v]) => v !== undefined));

/**
 * One tenant's consumption from the embedder's `meter.consumption(tenantId)` ->
 * {used, remaining?, limit?, unit?, entries?: [{at, kind, credits, projectId?}]}. Only these fields are passed on, so
 * nothing else a ledger keeps can reach a customer. The tenant id comes from sign-in, never from the request.
 */
export const creditConsumption = async (meter, tenantId) => {
  if (typeof meter?.consumption !== 'function') throw new EngineError('NOT_AVAILABLE', 'this service does not report credit consumption');
  const found = await meter.consumption(tenantId);
  if (amount(found?.used) === undefined) throw new EngineError('NOT_AVAILABLE', 'credit consumption is not available at the moment');
  return {
    ...pick(found, {used: amount, remaining: amount, limit: amount, unit: text}),
    ...(Array.isArray(found.entries) ? {entries: found.entries.slice(0, 500).map((e) => pick(e, {at: text, kind: text, credits: amount, projectId: text}))} : {}),
  };
};

/**
 * The credits the embedder's `meter.quote(tenantId, {kind, provider, estimatedUsd})` asks for work with this
 * estimate, or null when it cannot be said. The estimate stays on the server.
 */
export const creditQuote = async (meter, tenantId, {kind, provider, estimatedUsd}) => {
  if (estimatedUsd === 0) return 0;
  if (amount(estimatedUsd) === undefined || typeof meter?.quote !== 'function') return null;
  return amount(await meter.quote(tenantId, {kind, provider, estimatedUsd})) ?? null;
};
