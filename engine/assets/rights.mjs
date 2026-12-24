// A rights record says where an item came from and on what terms. It records a claim and its evidence; it
// does not prove them. Anything unknown or ambiguous is refused rather than guessed. See docs/ASSETS_AND_RIGHTS.md.

import {usedAssetIds} from '../render/preflight.mjs';
import {resolveActor} from '../rig.mjs';
import {needsConsent} from './voice.mjs';

const CC = /^CC-(BY|BY-SA|BY-ND|BY-NC|BY-NC-SA|BY-NC-ND)$/;
const VERSIONS = ['1.0', '2.0', '2.5', '3.0', '4.0'];
const text = (v) => typeof v === 'string' && v.trim().length > 0;

/** {id, version} from {license, version} or an SPDX-like "CC-BY-4.0"; null when it is not a known licence. */
export const parseLicense = (rights) => {
  let id = String(rights?.license ?? '').trim().toUpperCase().replace(/[\s_]+/g, '-');
  let version = rights?.version === undefined ? '' : String(rights.version).trim();
  const joined = /^(.*)-(\d\.\d)$/.exec(id);
  if (joined) {
    if (version && version !== joined[2]) return null;
    [, id, version] = joined;
  }
  if (id === 'OWNED' || id === 'CUSTOM') return {id, version};
  if (id === 'CC0' || id === 'PDM') return !version || version === '1.0' ? {id, version: '1.0'} : null;
  return CC.test(id) && VERSIONS.includes(version) ? {id, version} : null;
};

export const licenseName = ({id, version}) => (id === 'PDM' ? 'Public Domain Mark 1.0' : id === 'OWNED' ? 'own work' : id === 'CUSTOM' ? 'custom terms' : id === 'CC0' ? 'CC0 1.0' : `CC ${id.slice(3)} ${version}`);

/**
 * One shape for what the studio, MCP server and command line declare at import. A declaration is kept as
 * reported evidence, never as proof; nothing is added for unverified items.
 */
export const normalizeRights = (declared, now = new Date().toISOString()) => {
  if (!declared || declared.status === undefined || declared.status === 'unverified') return {...declared, status: 'unverified'};
  const {author, source, sourceUrl, evidence, ...rights} = declared;
  if (author && !rights.creator) rights.creator = author;
  const page = rights.sourcePage ?? sourceUrl ?? source;
  if (page) rights.sourcePage = page;
  if (rights.status === 'owned' && !rights.license) rights.license = 'OWNED';
  rights.evidence = typeof evidence === 'object' && evidence ? evidence
    : {note: text(evidence) ? evidence : 'declared by the person or agent importing the file', checkedAt: now, method: rights.status === 'owned' ? 'declared' : 'reported'};
  return rights;
};

/** What a record forbids or demands. Null when nothing is recorded. */
const restrictions = (rights) => {
  if (!rights || rights.status === undefined || rights.status === 'unverified') return null;
  const license = parseLicense(rights);
  if (!license) return new Set(['unknown']);
  const found = new Set(license.id.startsWith('CC-') ? ['credit'] : []);
  const parts = license.id.split('-');
  if (parts.includes('NC')) found.add('commercial');
  if (parts.includes('ND')) found.add('modify');
  if (parts.includes('SA')) found.add('share-alike');
  if (license.id === 'CUSTOM') {
    for (const key of ['commercial', 'modify', 'redistribute']) if (rights.terms?.[key] !== true) found.add(key);
    if (rights.terms?.attributionRequired) found.add('credit');
  }
  return found;
};

const covers = (a, b) => [...b].every((x) => a.has(x));
/** An end date that cannot be read stays: it makes the record a problem until a person corrects it. */
const earlier = (a, b) => (a === undefined ? b : b === undefined ? a : !(Date.parse(a) > 0) ? a : !(Date.parse(b) > 0) || Date.parse(b) < Date.parse(a) ? b : a);

/**
 * Two records of the same bytes as one that allows only what both allow. A record that says nothing is filled by one
 * that does; with `fill: false` it stays unrecorded and only notes a restriction, so nothing becomes cleared.
 * Licences that cannot be ordered become custom terms naming both. Consent, limits and end dates are never dropped.
 */
export const restrictRights = (known, other, {fill = true} = {}) => {
  if (!other) return known;
  const a = restrictions(known), b = restrictions(other);
  let base = known, rest = other;
  if (b && !a) {
    if (fill) [base, rest] = [other, known];
    // An unrecorded licence already refuses every use, so the other record may only add what it forbids, as a note.
    else if (b.size) base = {...known, status: 'unverified', limitations: [...(known.limitations ?? []), `also declared as "${other.license ?? other.status}"`]};
  }
  else if (a && b && !covers(a, b)) {
    if (covers(b, a)) [base, rest] = [other, known];
    else if (!a.has('unknown')) {
      if (b.has('unknown')) [base, rest] = [other, known];
      else {
        const all = new Set([...a, ...b]);
        const note = `combined from records that disagree: "${known.license}${known.version ? ` ${known.version}` : ''}" and "${other.license}${other.version ? ` ${other.version}` : ''}"`;
        const {version: _, ...kept} = known;
        base = {...kept, status: 'licensed', license: 'CUSTOM', limitations: [...(known.limitations ?? []), note],
          // Share-alike cannot be written as a term, so passing such a mix on needs the holder's permission.
          terms: {commercial: !all.has('commercial'), modify: !all.has('modify'), redistribute: !all.has('redistribute') && !all.has('share-alike'), attributionRequired: all.has('credit')}};
      }
    }
  }
  const merged = {...base};
  for (const key of ['creator', 'attribution', 'sourcePage', 'title', 'provider', 'itemId']) {
    if (merged[key] === undefined && rest?.[key] !== undefined) merged[key] = rest[key];
  }
  const limits = [...new Set([...(base?.limitations ?? []), ...(rest?.limitations ?? [])])];
  if (limits.length) merged.limitations = limits;
  const ends = earlier(known?.expiresAt, other.expiresAt);
  if (ends !== undefined) merged.expiresAt = ends;
  if (known?.consent === false || other.consent === false) merged.consent = false;
  // A record that says this is a person's or cloned voice brings the need for consent with it.
  const spoken = [known, other].find((r) => r && needsConsent(r));
  if (spoken && !needsConsent(merged)) {
    const {voiceType, provider, voice} = spoken;
    Object.assign(merged, {voiceType, ...(provider && voice ? {provider, voice} : {})});
  }
  return merged;
};

/** The stricter record to keep when the same file is declared again, or null when nothing gets stricter. */
export const tightenRights = (known, declared) => {
  if (!declared) return null;
  const merged = restrictRights(known, declared, {fill: false});
  const binding = (r) => JSON.stringify([[...(restrictions(r) ?? ['unrecorded'])].sort(), r?.limitations ?? [], r?.expiresAt ?? null, r?.consent === false, needsConsent(r ?? {})]);
  return binding(merged) === binding(known) ? null : merged;
};

/**
 * Problems as {code, message} plus obligations, whether or not the use is allowed. Codes: unknown (no licence on
 * record), record (the record is incomplete and has to be corrected), terms, NC and ND (the licence forbids this use).
 */
export const rightsDetail = (rights, {commercial = true, modify = true, redistribute = true} = {}) => {
  const problems = [], obligations = [];
  const refuse = (code, message) => problems.push({code, message});
  if (!rights || typeof rights !== 'object' || rights.status === 'unverified') {
    refuse('unknown', 'the rights have not been recorded');
    return {license: null, problems, obligations};
  }
  const license = parseLicense(rights);
  if (!license) {
    refuse('unknown', `licence "${rights.license ?? ''}" ${rights.version ?? ''} is unknown or ambiguous; record the exact licence and version`);
    return {license, problems, obligations};
  }
  const {id} = license;
  if (!rights.evidence || !(text(rights.evidence.url) || text(rights.evidence.note)) || !(Date.parse(rights.evidence.checkedAt) > 0)) {
    refuse('record', 'evidence of the licence (a page or note, with the date it was checked) is missing');
  }
  if (id !== 'OWNED' && !text(rights.sourcePage)) refuse('record', 'the source page is missing');
  // A licence that has run out, or whose end cannot be read, is corrected rather than confirmed away.
  if (rights.expiresAt !== undefined && !(Date.parse(rights.expiresAt) > Date.now())) refuse('record', `the licence expired or its end date is not a date (${String(rights.expiresAt).slice(0, 40)})`);

  if (id === 'CUSTOM') {
    for (const [key, wanted] of Object.entries({commercial, modify, redistribute})) {
      if (wanted && rights.terms?.[key] !== true) refuse('terms', `the custom terms do not state that ${key} use is allowed`);
    }
    if (rights.terms?.attributionRequired) obligations.push('credit the creator as the terms require');
  }
  if (id.includes('-NC')) {
    if (commercial) refuse('NC', 'non-commercial licence: not usable commercially');
    else obligations.push('non-commercial use only');
  }
  if (id.endsWith('-ND')) {
    // Putting sound to moving pictures counts as an adaptation under CC licences.
    if (modify || rights.type === 'audio') refuse('ND', 'no-derivatives licence: it cannot be edited, or set to video if it is audio');
    else obligations.push('use it unchanged: no cropping, recolouring or compositing');
  }
  if (CC.test(id)) {
    if (!text(rights.creator) && !text(rights.attribution)) refuse('record', 'the licence needs credit, but no creator or attribution is recorded');
    obligations.push(`credit the creator, link the source and licence, and say what was changed (${licenseName(license)})`);
    if (id.includes('-SA')) obligations.push(`share adaptations under ${licenseName(license)} or a compatible licence`);
  }
  if (id === 'PDM') obligations.push('public-domain mark is a statement by the publisher; other rights (people, trademarks) may still apply');
  if (/reported/i.test(rights.evidence?.method ?? '')) obligations.push('confirm the licence on the source page before publishing');
  for (const limit of rights.limitations ?? []) obligations.push(`limitation: ${limit}`);
  return {license, problems, obligations};
};

/** Every intent defaults to true: the strictest reading of a video that may be sold, is edited and is shared. */
export const checkRights = (rights, intent) => {
  const {problems, obligations} = rightsDetail(rights, intent);
  return {ok: !problems.length, problems: problems.map((p) => p.message), obligations: problems.length ? [] : obligations};
};

/** The data rigs that character layers really draw. The built-in example characters are the engine's own. */
export const usedRigs = (doc) => {
  const rigs = new Map();
  for (const scene of doc.timeline?.scenes ?? []) {
    for (const layer of scene.layers ?? []) {
      if (layer.type !== 'character') continue;
      const who = resolveActor(doc, layer.actorId ?? layer.character, scene);
      if (who.kind === 'rig') rigs.set(who.rig.id, who.rig);
    }
  }
  return [...rigs.values()];
};

/** As rightsDetail, for a rig. Without a rights record, only a "license" of own work or CC0 needs nothing more. */
export const rigDetail = (rig, intent) => {
  if (rig.rights) return rightsDetail(rig.rights, intent);
  const license = parseLicense({license: /^own work$/i.test(rig.license ?? '') ? 'OWNED' : String(rig.license ?? '').replace(/^CC0 1\.0$/i, 'CC0')});
  if (license && ['OWNED', 'CC0'].includes(license.id)) return {license, problems: [], obligations: []};
  return {license: null, obligations: [], problems: [{code: 'unknown', message: rig.license
    ? `the rig states "${String(rig.license).slice(0, 80)}", which is not a rights record; record "rights" on the rig` : 'the licence of the rig has not been recorded'}]};
};

/** {items, text, unverified, obligations}: credit lines for the export, and used assets whose rights cannot be stated. */
export const creditsFor = (doc, voices = []) => {
  const items = [], unverified = [], obligations = [];
  const used = usedAssetIds(doc);
  for (const asset of doc.assets.filter((a) => used.has(a.id))) {
    const rights = asset.rights;
    const license = rights?.status === 'unverified' ? null : parseLicense(rights);
    if (!license) { unverified.push(asset.id); continue; }
    // Credit and share-alike duties are the same for every use; whether the use is allowed is the gate's question.
    const owed = rightsDetail(rights, {commercial: false, modify: false, redistribute: false}).obligations;
    if (owed.length) obligations.push({assetId: asset.id, obligations: owed});
    if (license.id === 'OWNED') continue;
    const title = rights.title ?? asset.name ?? asset.id;
    const changes = rights.modifications?.length ? ` Changes: ${rights.modifications.join(', ')}.` : '';
    const credit = rights.attribution ?? `"${title}" by ${rights.creator ?? 'unknown creator'}, ${licenseName(license)}`;
    items.push({assetId: asset.id, license: licenseName(license), sourcePage: rights.sourcePage ?? null, required: license.id.startsWith('CC-') || !!rights.terms?.attributionRequired,
      text: `${credit}${rights.sourcePage ? ` (${rights.sourcePage})` : ''}.${changes}`});
  }
  for (const rig of usedRigs(doc)) {
    const id = `rig:${rig.id}`;
    const {license, problems, obligations: owed} = rigDetail(rig, {commercial: false, modify: false, redistribute: false});
    if (!license || problems.some((p) => p.code === 'unknown')) { unverified.push(id); continue; }
    if (owed.length) obligations.push({assetId: id, obligations: owed});
    if (license.id === 'OWNED' || !rig.rights) continue;
    const credit = rig.rights.attribution ?? `Character "${rig.name ?? rig.id}" by ${rig.rights.creator ?? 'unknown creator'}, ${licenseName(license)}`;
    items.push({assetId: id, license: licenseName(license), sourcePage: rig.rights.sourcePage ?? null, required: license.id.startsWith('CC-') || !!rig.rights.terms?.attributionRequired,
      text: `${credit}${rig.rights.sourcePage ? ` (${rig.rights.sourcePage})` : ''}.`});
  }
  const spoken = new Map(voices.map((v) => [`voice:${v.provider}:${v.voice}`, v]));
  for (const [id, v] of spoken) {
    // A voice model whose licence asks for credit is named with it.
    const owed = v.rights?.terms?.attributionRequired ? v.rights.attribution : null;
    items.push({assetId: id, license: null, sourcePage: v.rights?.sourcePage ?? null, required: !!owed,
      text: `Narration voice: AI-generated (${v.provider}${v.model && v.model !== v.provider ? ` ${v.model}` : ''}, voice ${v.voice}).${owed ? ` ${owed} (${v.rights.sourcePage}).` : ''}`});
  }
  return {items, text: items.map((i) => i.text).join('\n'), unverified, obligations};
};

/** The credits.txt file for what creditsFor returns. */
export const creditsText = ({items, text, unverified, obligations = []}) =>
  `${[items.length ? text : 'No credit lines are required by the recorded rights.', ...(unverified.length ? [`Rights not recorded for: ${unverified.join(', ')}`] : []),
    ...(obligations.length ? ['', 'Obligations:', ...obligations.map((o) => `- ${o.assetId}: ${o.obligations.join('; ')}`)] : [])].join('\n')}\n`;
