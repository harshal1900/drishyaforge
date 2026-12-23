// The one transport for provider APIs that need a key. https only (plain http on this machine), redirects are
// errors so a key never travels on, answers are bounded and type-checked, and no response body or URL query
// ever reaches an error message. Result files on other hosts are fetched with engine/assets/net.mjs instead.
import {EngineError} from '../schema.mjs';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const ALWAYS_RETRY = new Set([429, 503]); // the service says it did not do the work
const READ_RETRY = new Set([408, 500, 502, 504]);
const MAX_RETRIES = 3;

export const isLoopback = (url) => LOOPBACK.has(new URL(url).hostname);

/** A configured base URL, or a refusal. */
export const baseUrl = (value) => {
  let url;
  try { url = new URL(String(value).replace(/\/+$/, '')); } catch { throw new EngineError('PROVIDER_CONFIG', 'a provider address is not a URL'); }
  if (url.username || url.password || url.search || (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback(url)))) {
    throw new EngineError('PROVIDER_CONFIG', 'a provider address must use https (plain http only on this machine) and hold no credentials or query');
  }
  return url.href.replace(/\/+$/, '');
};

/** `billable: false` means the request certainly was not processed, so nothing can be charged for it. */
const failure = (message, extra) => Object.assign(new EngineError('PROVIDER_FAILED', message), extra);

const readBounded = async (response, maxBytes, host) => {
  const tooLarge = () => failure(`the answer from ${host} is too large`, {billable: true});
  if (Number(response.headers.get('content-length') ?? 0) > maxBytes) throw tooLarge();
  if (!response.body) {
    const data = Buffer.from(await response.arrayBuffer());
    if (data.length > maxBytes) throw tooLarge();
    return data;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) throw tooLarge();
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Returns {data, type, status, headers}. `accept` lists content types; an entry ending in "/" matches a family.
 * A POST is repeated only when the service says it did not process it, so a paid request is never doubled.
 */
export const request = async (url, {method = 'GET', headers = {}, json, body, accept = ['application/json'], maxBytes = 2 * 1024 ** 2,
  timeoutMs = 120_000, retries = 2, signal, fetch = globalThis.fetch, sleep = wait} = {}) => {
  const {host} = new URL(url);
  const read = method === 'GET';
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw new EngineError('CANCELLED', 'the request was cancelled');
    const limit = AbortSignal.timeout(timeoutMs);
    let problem, delay = 500 * 2 ** attempt;
    try {
      const response = await fetch(url, {
        method, redirect: 'error', signal: signal ? AbortSignal.any([signal, limit]) : limit,
        headers: {'user-agent': 'DrishyaForge', ...(json ? {'content-type': 'application/json'} : {}), ...headers},
        ...(json ? {body: JSON.stringify(json)} : body ? {body} : {}),
      });
      if (response.ok) {
        const type = String(response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
        if (!accept.some((a) => (a.endsWith('/') ? type.startsWith(a) : type === a))) throw failure(`${host} answered with unexpected content type "${type.slice(0, 80)}"`, {billable: true});
        return {data: await readBounded(response, maxBytes, host), type, status: response.status, headers: response.headers};
      }
      await response.body?.cancel?.().catch(() => {});
      const {status} = response;
      const after = Number(response.headers.get('retry-after'));
      if (after > 0) delay = Math.min(30_000, after * 1000);
      problem = failure(`${host} answered ${status}`, {status, billable: status >= 500 && status !== 503, retry: ALWAYS_RETRY.has(status) || (read && READ_RETRY.has(status))});
    } catch (error) {
      if (signal?.aborted) throw new EngineError('CANCELLED', 'the request was cancelled');
      if (error instanceof EngineError) throw error;
      problem = failure(limit.aborted ? `${host} did not answer in time` : `${host} could not be reached`, {billable: true, retry: read});
    }
    if (!problem.retry || attempt >= Math.min(retries, MAX_RETRIES)) throw problem;
    await sleep(delay);
  }
};

export const requestJson = async (url, options) => {
  const {data, headers} = await request(url, options);
  try { return {body: JSON.parse(data.toString('utf8')), headers}; } catch { throw failure(`${new URL(url).host} did not answer with JSON`, {billable: true}); }
};
