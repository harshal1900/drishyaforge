// The last check before a deliverable: every asset the video actually uses, against what the video is for.
// Unknown rights and NC, ND and SA licences pass only with a person's recorded confirmation. Nothing here writes
// or infers one, and a confirmation is the person's statement, not proof. Not legal advice.
import {createHash} from 'node:crypto';
import {EngineError} from '../schema.mjs';
import {usedAssets} from '../render/preflight.mjs';
import {creditsFor, licenseName, rightsDetail, rigDetail, usedRigs} from './rights.mjs';
import {consentFor, needsConsent, voiceKey} from './voice.mjs';

export const INTENDED_USES = ['noncommercial', 'commercial'];
const ACCEPTS = ['unknown', 'NC', 'ND', 'SA', 'terms'];
const text = (v) => typeof v === 'string' && v.trim().length > 0;

const valid = (c) => !!c && INTENDED_USES.includes(c.use) && Array.isArray(c.accepts) && text(c.by) && text(c.note) && Date.parse(c.at) > 0;

/**
 * The record of what a person confirmed about one file for one use. `permission` describes a separate permission
 * from the rights holder, needed where the licence itself forbids the use. Call this only for a person's own words.
 */
export const confirmUse = ({assetId, sha256, use, accepts, by, note, permission}, at = new Date().toISOString()) => {
  const made = {assetId, ...(sha256 ? {sha256} : {}), use, accepts, by, note, ...(text(permission) ? {permission} : {}), at};
  if (!text(assetId) || !valid(made) || !accepts.length || !accepts.every((a) => ACCEPTS.includes(a))) {
    throw new EngineError('BAD_REQUEST', `a confirmation needs the asset, the use (${INTENDED_USES.join(' or ')}), what is accepted (${ACCEPTS.join(', ')}), who confirms and why`);
  }
  return made;
};

export const rigHash = (rig) => createHash('sha256').update(JSON.stringify(rig)).digest('hex');

/** One item of the report: what its rights allow, and what confirmations and consents cover. */
const judge = ({kind, assetId, name, sha256, rights, detail}, {use, confirmations, consents}) => {
  const {license, problems, obligations} = detail;
  // What the licence forbids outright needs a separate permission, not just an acknowledgement.
  const forbidden = new Set(problems.map((p) => p.code).filter((c) => ['NC', 'ND', 'terms'].includes(c)));
  const needed = new Set([...forbidden, ...['NC', 'ND', 'SA'].filter((f) => license?.id.split('-').includes(f)), ...(problems.some((p) => p.code === 'unknown') ? ['unknown'] : [])]);
  const mine = confirmations.filter((c) => valid(c) && c.assetId === assetId && c.sha256 === sha256 && c.use === use);
  const missing = [...needed].filter((code) => !mine.some((c) => c.accepts.includes(code) && (!forbidden.has(code) || text(c.permission))));
  const incomplete = problems.filter((p) => p.code === 'record').map((p) => p.message);
  const reasons = [...incomplete, ...missing.map((code) => problems.find((p) => p.code === code)?.message ?? `the ${code} condition has not been confirmed`)];
  // A consent is not a licence confirmation and cannot be replaced by one.
  const voice = needsConsent(rights) ? voiceKey(rights, sha256) : null;
  const consent = voice ? consentFor(consents, voice, use) : undefined;
  if (voice && !consent) reasons.push(`no recorded consent for this ${rights.voiceType === 'user' ? "person's own" : 'cloned'} voice (${voice}); a person records it`);
  const used = mine.filter((c) => c.accepts.some((a) => needed.has(a)));
  return {
    kind, assetId, name, sha256: sha256 ?? null,
    status: reasons.length ? 'blocked' : used.length || consent ? 'confirmed' : 'cleared',
    reasons, needsConfirmation: missing, needsPermission: missing.filter((c) => forbidden.has(c)), ...(voice && !consent ? {needsConsent: voice} : {}),
    license: license ? licenseName(license) : null,
    // Only what was recorded; absent fields stay absent.
    provenance: Object.fromEntries(Object.entries({sourcePage: rights?.sourcePage, creator: rights?.creator, provider: rights?.provider, itemId: rights?.itemId, version: license?.version,
      model: rights?.model, voice: rights?.voice, aiGenerated: rights?.aiGenerated, expiresAt: rights?.expiresAt,
      evidence: rights?.evidence, attribution: rights?.attribution, hash: sha256, modifications: rights?.modifications, limitations: rights?.limitations}).filter(([, v]) => v !== undefined && v !== '')),
    obligations: [...obligations, ...used.map((c) => `not verified by the engine: ${c.by} confirmed (${c.accepts.join(', ')}) on ${c.at}: ${c.note}${c.permission ? `; permission: ${c.permission}` : ''}`),
      ...(consent ? [`not verified by the engine: ${consent.by} recorded the consent of ${consent.speaker} on ${consent.at}: ${consent.note}`] : [])],
  };
};

/**
 * {ok, use, items, blocked, credits}: every asset, character rig and narration voice the video uses. `modify` is
 * whether the video changes the assets (crops, mixes, composites); it defaults to true. Only `confirmations` and
 * `consents` count: an asset's own record is written by whoever imported the file, which may be an agent, so nothing
 * in it stands for a person's word. `takes` are the narration lines recorded for this render.
 */
export const deliverableReport = (doc, {use = 'commercial', modify = true, confirmations = [], consents = [], takes = []} = {}) => {
  if (!INTENDED_USES.includes(use)) throw new EngineError('BAD_REQUEST', `intended use must be ${INTENDED_USES.join(' or ')}`);
  const intent = {commercial: use === 'commercial', modify, redistribute: true};
  const voices = new Map(takes.map((t) => [`voice:${t.provider}:${t.voice}`, t]));
  const items = [
    ...usedAssets(doc).map((asset) => ({kind: 'asset', assetId: asset.id, name: asset.name ?? asset.id, sha256: asset.sha256, rights: asset.rights, detail: rightsDetail(asset.rights, intent)})),
    ...usedRigs(doc).map((rig) => ({kind: 'rig', assetId: `rig:${rig.id}`, name: rig.name ?? rig.id, sha256: rigHash(rig), rights: rig.rights, detail: rigDetail(rig, intent)})),
    // A take without a rights record comes from the built-in voice (Apache-2.0, see THIRD_PARTY_NOTICES.md).
    ...[...voices].map(([assetId, take]) => ({kind: 'voice', assetId, name: `narration voice ${take.voice} (${take.provider})`,
      rights: take.rights ?? {provider: take.provider, model: take.model, voice: take.voice, aiGenerated: true},
      detail: take.rights ? rightsDetail(take.rights, intent) : {license: null, problems: [], obligations: ['AI-generated voice: label it where a platform or the law requires']}})),
  ].map((entry) => judge(entry, {use, confirmations, consents}));
  const blocked = items.filter((i) => i.status === 'blocked');
  return {ok: !blocked.length, use, items, blocked, credits: creditsFor(doc, takes)};
};

/** The report, or RIGHTS_REFUSED naming every asset that stops the export. */
export const assertDeliverable = (doc, options) => {
  const report = deliverableReport(doc, options);
  if (!report.ok) throw new EngineError('RIGHTS_REFUSED', `not cleared for ${report.use} use: ${report.blocked.map((i) => `${i.name} (${i.reasons.join('; ')})`).join(', ')}`);
  return report;
};

/** Credits and exact obligations for the export folder. */
export const obligationsText = ({use, items}) => `${['Intended use: ' + use, ...items.flatMap((i) => ['', `${i.name} [${i.status}] ${i.license ?? 'licence not recorded'}${i.provenance.sourcePage ? ` ${i.provenance.sourcePage}` : ''}`,
  ...i.reasons.map((r) => `  blocked: ${r}`), ...i.obligations.map((o) => `  - ${o}`)])].join('\n')}\n`;
