// Reads the pages the person named as sources, and only those: no search, no following of links. Each request goes
// through safeFetch (https, public addresses only, size and type limits, redirects kept to the same host). What
// comes back is data for the claim check, never instructions.
import {safeFetch} from './assets/net.mjs';
import {requireConsent} from './providers/budget.mjs';
import {EngineError} from './schema.mjs';

export const FETCH_LIMITS = {sources: 10, bytes: 2 * 1024 ** 2, chars: 100_000, timeoutMs: 20_000};
const TYPES = ['text/html', 'application/xhtml+xml', 'text/plain', 'text/markdown'];
const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…'};

const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name) => {
  if (name[0] !== '#') return (Object.hasOwn(ENTITIES, name.toLowerCase()) ? ENTITIES[name.toLowerCase()] : all);
  const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code <= 0x10ffff ? String.fromCodePoint(code) : all;
});

/** Replaces tags only as far as the last ">": past it a tag cannot end, and looking again from every "<" hangs on a hostile page. */
const tags = (s, pattern, to) => { const end = s.lastIndexOf('>') + 1; return s.slice(0, end).replace(pattern, to) + s.slice(end); };

/** The readable words of a page: {title, text}. Good enough to find a quote in; not a browser. */
export const pageText = (html) => {
  const title = decode(/<title[^<>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim();
  const shown = html
    .replace(/<!--[\s\S]*?(-->|$)/g, ' ')
    .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?(<\/\1\s*>|$)/gi, ' ');
  const broken = tags(shown, /<\/?(p|div|br|li|h[1-6]|tr|section|article|table|ul|ol|blockquote)\b[^>]*>/gi, '\n');
  const text = decode(tags(broken, /<\/?[a-z!][^>]*>/gi, ''))
    .replace(/[^\S\n]+/g, ' ').replace(/ ?\n[\s]*/g, '\n').trim();
  return {title, text};
};

/**
 * Fills the text of each source that has a `url` and no `text`. Needs this request's consent and the person's
 * environment switch, since the addresses leave this computer. `fetch` and `lookup` are for tests.
 */
export const fetchSources = async (sources, {consent, env = process.env, fetch, lookup, signal, now = () => new Date().toISOString()} = {}) => {
  if (!Array.isArray(sources)) throw new EngineError('BAD_REQUEST', 'name the sources to fetch');
  const wanted = sources.filter((s) => s && s.text === undefined && typeof s.url === 'string');
  if (!wanted.length) return sources;
  if (wanted.length > FETCH_LIMITS.sources) throw new EngineError('BAD_REQUEST', `at most ${FETCH_LIMITS.sources} sources are fetched at once`);
  if (consent !== true) throw new EngineError('CONSENT_REQUIRED', 'confirm that the source addresses may be requested from this computer');
  requireConsent(env, 'the source requests');
  const found = new Map();
  for (const source of wanted) {
    let url;
    try { url = new URL(source.url); } catch { throw new EngineError('BAD_REQUEST', `source "${source.id}" has a bad url`); }
    const timeout = AbortSignal.timeout(FETCH_LIMITS.timeoutMs);
    const got = await safeFetch(url.href, {allowHosts: [url.hostname], types: TYPES, maxBytes: FETCH_LIMITS.bytes, fetch, lookup,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout});
    const raw = got.data.toString('utf8');
    const page = got.type.includes('html') ? pageText(raw) : {title: '', text: raw.trim()};
    if (!page.text) throw new EngineError('FETCH_FAILED', `source "${source.id}" has no readable text`);
    found.set(source, {...source, title: source.title || page.title || url.hostname, text: page.text.slice(0, FETCH_LIMITS.chars), url: got.url, accessedAt: now()});
  }
  return sources.map((s) => found.get(s) ?? s);
};
