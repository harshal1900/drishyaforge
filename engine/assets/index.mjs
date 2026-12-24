// Rights-aware assets: check terms, search what is already held before looking elsewhere, and list credits.
import {EngineError} from '../schema.mjs';
import {checkRights} from './rights.mjs';

export {checkRights, creditsFor, creditsText, licenseName, normalizeRights, parseLicense, rightsDetail, rigDetail, usedRigs} from './rights.mjs';
export {consentFor, makeConsent, needsConsent, voiceKey} from './voice.mjs';
export {assertDeliverable, confirmUse, deliverableReport, obligationsText} from './gate.mjs';
export {openCatalog} from './catalog.mjs';
export {planAssets, relevance, TIERS} from './discovery.mjs';
export {clearedImport, findSound, OBTAINED} from './sound.mjs';
export {checkAtlas, checkFont} from './data.mjs';
export {openverse} from './openverse.mjs';
export {isPublicAddress, safeFetch} from './net.mjs';
export {cancelGeneration, enableGenerator, generationRights, generationStatus, listGenerators, negotiate, registerGenerator, removeGenerator, submitGeneration} from './generate.mjs';

/**
 * A stock provider is {id, search(query, {kind, intent, limit, allowNetwork, signal}) -> [{kind, rights, ...}]}
 * (openverse.mjs is one). Configured services are in engine/providers; generate.mjs is the contract for your own.
 *
 * Local catalog first. Online providers are asked only with allowNetwork: true. Results whose rights do not
 * allow `intent` are returned separately with the reasons.
 */
export const searchAssets = async (query, {catalog, providers = [], kind, intent = {}, limit = 10, allowNetwork = false, signal} = {}) => {
  if (typeof query !== 'string' || !query.trim()) throw new EngineError('BAD_REQUEST', 'say what to search for');
  const found = (catalog?.search(query, {kind, limit}) ?? []).map((item) => ({...item, from: 'catalog'}));
  const notes = [];
  if (providers.length && allowNetwork !== true) notes.push('online search is off, so only the local catalog was searched');
  if (allowNetwork === true) {
    for (const provider of providers) {
      try {
        found.push(...(await provider.search(query, {kind, intent, limit, allowNetwork, signal})).map((item) => ({...item, from: provider.id})));
      } catch (error) {
        notes.push(`${provider.id}: ${error.message}`);
      }
    }
  }
  const results = [], rejected = [], seen = new Set();
  for (const item of found) {
    // An item with nothing to identify it by is never taken for a repeat of another.
    const key = item.rights.itemId ? `${item.rights.provider}:${item.rights.itemId}` : item.sha256 ?? item.ref ?? item.id ?? item;
    if (seen.has(key)) continue;
    seen.add(key);
    const check = checkRights(item.rights, intent);
    (check.ok ? results : rejected).push({...item, check});
  }
  return {results: results.slice(0, limit), rejected, notes};
};
