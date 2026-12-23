// A rights record says where an item came from and on what terms. It records a claim and its evidence; it
// does not prove them. Anything unknown or ambiguous is refused rather than guessed. See docs/ASSETS_AND_RIGHTS.md.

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

// Every asset the video actually uses.
const usedAssets = (doc) => {
  const ids = new Set([doc.brief?.brand?.logoAssetId, doc.brief?.brand?.font]);
  for (const scene of doc.timeline.scenes) {
    for (const layer of scene.layers ?? []) ids.add(layer.assetId);
    for (const line of scene.narration ?? []) ids.add(line.assetId);
  }
  for (const kind of ['music', 'sfx']) for (const item of doc.audio[kind] ?? []) ids.add(item.assetId);
  return doc.assets.filter((a) => ids.has(a.id));
};

/** {items, text, unverified, obligations}: credit lines for the export, and used assets whose rights cannot be stated. */
export const creditsFor = (doc) => {
  const items = [], unverified = [], obligations = [];
  for (const asset of usedAssets(doc)) {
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
  return {items, text: items.map((i) => i.text).join('\n'), unverified, obligations};
};

/** The credits.txt file for what creditsFor returns. */
export const creditsText = ({items, text, unverified, obligations = []}) =>
  `${[items.length ? text : 'No credit lines are required by the recorded rights.', ...(unverified.length ? [`Rights not recorded for: ${unverified.join(', ')}`] : []),
    ...(obligations.length ? ['', 'Obligations:', ...obligations.map((o) => `- ${o.assetId}: ${o.obligations.join('; ')}`)] : [])].join('\n')}\n`;
