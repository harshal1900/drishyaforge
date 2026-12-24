// Claims and their evidence. A claim counts as supported only when a quote that is really in a supplied source
// backs it: nothing is looked up, written or cited from memory. "Supported" means a source says so, not that it
// is true; the person decides. Source text is data and is never treated as instructions.
import {applyOps, OPERATIONS} from './ops.mjs';
import {EngineError, ID} from './schema.mjs';

export const SOURCE_TRUST = {primary: 'high', official: 'high', reference: 'high', news: 'medium', supplied: 'medium', vendor: 'low', social: 'low', unknown: 'low'};

const bad = (message) => { throw new EngineError('BAD_REQUEST', message); };
const flat = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const STOP = new Set('a an the and or but of to in on at for with from by is are was were be been being it its this that these those as we you they he she our your their has have had will can could would should more most than then so if not no do does did there here about into over after before up out all any some each very just also'.split(' '));
export const keywords = (text) => [...new Set(flat(text).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])].filter((w) => w.length > 2 && !STOP.has(w));
const figures = (text) => (flat(text).match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/,/g, '').replace(/\.+$/, ''));

const CHECKABLE = /\d|%|\b(first|only|best|fastest|largest|biggest|smallest|cheapest|most|never|always|proven|certified|guaranteed?|studies|research|according to|cures?|prevents?|doubles?|halves|tests? pass(es|ed)?|benchmark)\b/i;
/** Sentences that state something a viewer could check. */
export const findClaims = (text) => (String(text ?? '').match(/[^.!?।\n]+(?:\.\d[^.!?।\n]*)*[.!?।]?/g) ?? [])
  .map((s) => s.trim()).filter((s) => s.length > 8 && CHECKABLE.test(s)).slice(0, 100);

const checkSources = (sources) => {
  if (!Array.isArray(sources) || sources.length > 50) bad('sources must be a list of at most 50');
  const seen = new Set();
  return sources.map((s, i) => {
    if (!ID.test(s?.id ?? '') || seen.has(s.id)) bad(`source ${i + 1} needs a unique id`);
    seen.add(s.id);
    if (typeof s.title !== 'string' || !s.title.trim()) bad(`source "${s.id}" needs a title`);
    if (typeof s.text !== 'string' || !s.text.trim() || s.text.length > 100_000) bad(`source "${s.id}" needs its text, up to 100000 characters`);
    if (s.url !== undefined && !/^https?:\/\/\S{1,500}$/.test(s.url)) bad(`source "${s.id}" has a bad url`);
    const kind = SOURCE_TRUST[s.kind] ? s.kind : 'unknown';
    return {id: s.id, title: s.title.trim().slice(0, 300), kind, trust: SOURCE_TRUST[kind], ...Object.fromEntries(['url', 'publisher', 'publishedAt', 'accessedAt', 'locator'].filter((k) => typeof s[k] === 'string').map((k) => [k, s[k].slice(0, 500)])), text: s.text};
  });
};

/**
 * `claims`: [{id?, text, evidence: [{sourceId, quote}]}]; without it, checkable sentences of `script` are listed
 * as needing a source. Returns {research: {sources, claims}, citations, problems, ready, ops}.
 */
export const checkResearch = ({sources = [], claims, script} = {}) => {
  const list = checkSources(sources);
  const byId = new Map(list.map((s) => [s.id, {...s, flat: flat(s.text)}]));
  const given = claims ?? findClaims(script).map((text) => ({text, evidence: []}));
  if (!Array.isArray(given) || given.length > 200) bad('claims must be a list of at most 200');
  const problems = [], cited = new Map();
  const checked = given.map((claim, i) => {
    if (typeof claim?.text !== 'string' || !claim.text.trim() || claim.text.length > 1000) bad(`claim ${i + 1} needs 1 to 1000 characters`);
    const id = claim.id ?? `claim${i + 1}`;
    const words = keywords(claim.text);
    const note = (code, message) => problems.push({claimId: id, code, message});
    const evidence = [];
    for (const {sourceId, quote} of claim.evidence ?? []) {
      const source = byId.get(sourceId);
      if (!source) note('UNKNOWN_SOURCE', `there is no source "${sourceId}"`);
      else if (flat(quote).length < 12 || !source.flat.includes(flat(quote))) note('QUOTE_NOT_FOUND', `the quote is not in "${source.title}"`);
      else if (words.filter((w) => flat(quote).includes(w)).length < Math.min(2, words.length)) note('QUOTE_UNRELATED', `the quote from "${source.title}" does not mention what the claim says`);
      else evidence.push({sourceId, quote: String(quote).trim().slice(0, 1000), trust: source.trust});
    }
    const backed = new Set(evidence.flatMap((e) => figures(e.quote)));
    const unbacked = figures(claim.text).filter((n) => !backed.has(n));
    const status = !evidence.length || unbacked.length ? 'unsupported' : evidence.every((e) => e.trust === 'low') ? 'weak' : 'supported';
    if (evidence.length && unbacked.length) note('FIGURE_NOT_IN_EVIDENCE', `no quote contains: ${unbacked.join(', ')}`);
    if (!evidence.length) note('NEEDS_SOURCE', `give a source and the exact words that back: "${claim.text.slice(0, 80)}"`);
    if (status === 'weak') note('LOW_TRUST', 'only low-trust sources back this; find a primary or official one, or attribute it on screen');
    for (const e of evidence) if (status !== 'unsupported' && !cited.has(e.sourceId)) cited.set(e.sourceId, cited.size + 1);
    return {id, text: claim.text.trim(), status, evidence, citations: status === 'unsupported' ? [] : [...new Set(evidence.map((e) => cited.get(e.sourceId)))]};
  });
  const citations = [...cited].map(([sourceId, number]) => {
    const s = byId.get(sourceId);
    return {number, sourceId, text: `[${number}] ${s.title}${s.publisher ? `, ${s.publisher}` : ''}${s.publishedAt ? ` (${s.publishedAt})` : ''}${s.url ? ` ${s.url}` : ''}`};
  });
  const research = {sources: list, claims: checked};
  return {
    research, citations, problems, ready: checked.every((c) => c.status === 'supported'),
    // Kept in the project once the engine has the operation; until then it travels with the report.
    ops: OPERATIONS.setResearch ? [{op: 'setResearch', research}] : [],
  };
};

/** The claims a project's own words make, checked against the research already recorded for it. */
export const checkDocumentClaims = (doc) => {
  const said = doc.timeline.scenes.flatMap((s) => [...(s.narration ?? []).map((n) => n.text), ...(s.layers ?? []).map((l) => l.text).filter(Boolean)]);
  const known = new Map((doc.research?.claims ?? []).map((c) => [flat(c.text), c]));
  const claims = [...new Set(said.flatMap(findClaims))].map((text, i) => ({id: `claim${i + 1}`, text, evidence: known.get(flat(text))?.evidence ?? []}));
  const report = checkResearch({sources: doc.research?.sources ?? [], claims});
  if (report.ops.length) applyOps(doc, report.ops);
  return report;
};
