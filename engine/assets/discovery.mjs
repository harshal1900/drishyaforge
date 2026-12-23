// Where a planner or template looks for material, cheapest and safest first: the person's own files, the local
// catalog, free sources with stated licences, and paid ones only when approved by name. Only metadata is read.
// Nothing here downloads or generates; a need that stays unmet comes back as a proposal for the person.
import {EngineError} from '../schema.mjs';
import {checkRights} from './rights.mjs';

export const TIERS = ['own', 'catalog', 'free', 'paid'];

const words = (v) => String(v ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** How much of the query the title, name and tags cover, from 0 to 1. */
export const relevance = (query, item) => {
  const wanted = words(query);
  const have = new Set(words([item.title, item.name, ...(item.tags ?? [])].join(' ')));
  return wanted.length ? wanted.filter((w) => have.has(w)).length / wanted.length : 0;
};
const keyOf = (item) => (item.rights?.itemId ? `${item.rights.provider}:${item.rights.itemId}` : item.sha256 ?? item.ref ?? item.id);

/**
 * Candidates for each need {id, query, kind}. Later tiers are asked only while a need has nothing usable.
 * `userAssets` are the project's own assets (doc.assets). `providers` are {id, kinds?, paid?, search}; free ones
 * need allowNetwork, paid ones also their id in approvedPaid. Returns {plan, notes}.
 */
export const planAssets = async (needs, {userAssets = [], catalog, providers = [], intent = {}, allowNetwork = false, approvedPaid = [], limit = 5, signal} = {}) => {
  if (!Array.isArray(needs) || needs.length > 100) throw new EngineError('BAD_REQUEST', 'give at most 100 needs');
  const notes = new Set(), plan = [];
  if (providers.length && allowNetwork !== true) notes.add('online search is off, so only held material was searched');
  for (const need of needs) {
    if (!need?.query?.trim() || !need.kind) throw new EngineError('BAD_REQUEST', 'each need has a query and a kind');
    const found = [], rejected = [], seen = new Set();
    const consider = (items, tier) => {
      for (const item of items) {
        if (item.kind !== need.kind || seen.has(keyOf(item))) continue;
        seen.add(keyOf(item));
        const check = checkRights(item.rights, intent);
        // A person's own file is theirs to choose: it is offered with its problems, and the export gate decides.
        (check.ok || tier === 'own' ? found : rejected).push({...item, tier, check, score: relevance(need.query, item)});
      }
    };
    consider(userAssets.filter((a) => relevance(need.query, a) > 0), 'own');
    if (!found.length) consider(catalog?.search('', {kind: need.kind, limit: Infinity}).filter((x) => relevance(need.query, x) > 0) ?? [], 'catalog');
    for (const tier of ['free', 'paid']) {
      if (found.length || allowNetwork !== true) continue;
      for (const provider of providers) {
        const paid = provider.paid === true;
        if (paid !== (tier === 'paid') || (paid && !approvedPaid.includes(provider.id)) || (provider.kinds && !provider.kinds.includes(need.kind))) continue;
        try {
          consider(await provider.search(need.query, {kind: need.kind, intent, limit, allowNetwork, signal}), tier);
        } catch (error) {
          if (signal?.aborted) throw error;
          notes.add(`${provider.id}: ${error.message}`);
        }
      }
    }
    found.sort((a, b) => b.score - a.score);
    const offered = found.slice(0, limit);
    plan.push({need, selected: offered[0] ?? null, alternatives: offered.slice(1), rejected,
      ...(offered.length ? {} : {missing: {query: need.query, kind: need.kind, proposals: [
        `import your own ${need.kind} for "${need.query}"`,
        ...(allowNetwork === true ? ['try different search words or a simpler shape or text layer'] : ['allow an online search of free sources']),
        ...providers.filter((p) => p.paid && !approvedPaid.includes(p.id) && (!p.kinds || p.kinds.includes(need.kind))).map((p) => `approve the paid service ${p.id}`),
      ]}})});
  }
  return {plan, notes: [...notes]};
};
