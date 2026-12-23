// Music and ambience: search the sources that state a licence per item, and a way in for files a person has
// cleared themselves (a SoundCloud download the creator offered, a purchased track). Nothing here reads a
// streaming page or address, and no right is inferred from where a file came from.
import {closeSync, lstatSync, openSync, readSync} from 'node:fs';
import path from 'node:path';
import {sniff} from '../media/probe.mjs';
import {EngineError} from '../schema.mjs';
import {planAssets} from './discovery.mjs';
import {normalizeRights, parseLicense} from './rights.mjs';

const SEARCH = {music: (mood) => `${mood} music`, ambience: (mood) => `${mood} ambience`};

/**
 * Candidates for a music bed or ambience. Needs audio providers (stock.mjs: freesound, wikimedia, openverse) and
 * the same switches as planAssets. No-derivatives licences are always rejected: setting audio to video adapts it.
 */
export const findSound = async ({type = 'music', mood, minSeconds = 0}, options = {}) => {
  if (!SEARCH[type] || !mood?.trim()) throw new EngineError('BAD_REQUEST', `say ${Object.keys(SEARCH).join(' or ')} and the mood or place`);
  const long = (item) => { const s = item.duration ?? item.rights?.duration; return s === undefined || s >= minSeconds; };
  const {providers = [], catalog} = options;
  const {plan, notes} = await planAssets([{id: type, query: SEARCH[type](mood.trim()), kind: 'audio'}], {
    ...options, intent: {...options.intent, modify: true}, limit: 20,
    userAssets: (options.userAssets ?? []).filter(long),
    ...(catalog ? {catalog: {search: (...args) => catalog.search(...args).filter(long)}} : {}),
    providers: providers.map((p) => ({id: p.id, kinds: p.kinds, paid: p.paid, search: async (...args) => (await p.search(...args)).filter(long)})),
  });
  return {...plan[0], notes};
};

export const OBTAINED = ['creator-download', 'sent-by-creator', 'own-work', 'purchased-licence'];
const AUDIO = {'.mp3': ['mp3'], '.wav': ['wave'], '.flac': ['flac'], '.ogg': ['ogg'], '.m4a': ['isom']};
const text = (v) => typeof v === 'string' && v.trim().length > 0;
const bad = (message) => new EngineError('RIGHTS_REFUSED', message);

/**
 * Checks a person's declaration for a local audio file and returns {file, rights} for engine.importAsset.
 * `confirmedBy` and `note` are the person's own; leave a field empty rather than fill it in for them.
 */
export const clearedImport = (file, {obtained, sourcePage, creator, title, license, version, terms, confirmedBy, note} = {}, at = new Date().toISOString()) => {
  if (/^[a-z][a-z0-9+.-]+:\/\//i.test(String(file))) throw bad('give a file you already have, not an address');
  if (!OBTAINED.includes(obtained)) throw bad(`say how you got the file: ${OBTAINED.join(', ')}. Recording or ripping a stream is not one of them`);
  if (!text(confirmedBy) || !text(note)) throw bad('record who confirms the permission and what it rests on');
  const own = obtained === 'own-work';
  if (!own && (!text(creator) || !/^https:\/\/[^\s"<>]+$/.test(sourcePage ?? ''))) throw bad('record the creator and the https page of the item');
  const chosen = own ? 'OWNED' : license;
  if (!parseLicense({license: chosen, version})) throw bad('record the exact licence and version, or CUSTOM with the terms');
  const allowed = AUDIO[path.extname(String(file)).toLowerCase()];
  const stat = lstatSync(file, {throwIfNoEntry: false});
  if (!allowed || !stat?.isFile()) throw new EngineError('BAD_SOURCE', `give a regular ${Object.keys(AUDIO).join(', ')} file`);
  const head = Buffer.alloc(16);
  const handle = openSync(file, 'r');
  try { readSync(handle, head, 0, head.length, 0); } finally { closeSync(handle); }
  if (!allowed.includes(sniff(head))) throw new EngineError('BAD_MEDIA', 'the file is not the audio its name says');
  return {file: path.resolve(file), rights: normalizeRights({
    status: own ? 'owned' : 'licensed', license: chosen, ...(version ? {version} : {}), ...(terms ? {terms} : {}), type: 'audio',
    ...(text(creator) ? {creator} : {}), ...(text(title) ? {title} : {}), ...(sourcePage ? {sourcePage} : {}), obtained, declaredBy: 'person',
    evidence: {note: `${confirmedBy}: ${note}`, checkedAt: at, method: 'reported by the person importing the file'},
    modifications: [], limitations: [],
  })};
};
