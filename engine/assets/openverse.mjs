// Openverse discovery and download, without a key. UNVERIFIED: written from the public API documentation as
// remembered (api.openverse.org/v1, images and audio) and never run against the service. Openverse aggregates
// other sites, so every licence is "reported" and has to be confirmed on the item's own page.
// Nothing here runs unless the caller passes allowNetwork: true, which only a person's choice should set.
import {createHash} from 'node:crypto';
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {safeFetch} from './net.mjs';
import {parseLicense} from './rights.mjs';

const API = 'api.openverse.org';
export const DOWNLOAD_HOSTS = ['upload.wikimedia.org', 'live.staticflickr.com', API];
const TYPES = {
  image: {'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif'},
  audio: {'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'application/ogg': '.ogg', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/flac': '.flac'},
};
const MAX = {image: 32 * 1024 ** 2, audio: 64 * 1024 ** 2};

const allowed = (allowNetwork) => {
  if (allowNetwork !== true) throw new EngineError('NETWORK_DISABLED', 'online asset search is off; a person has to turn it on');
};
const plain = (v) => (typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 500) : undefined);
const web = (v) => (typeof v === 'string' && /^https?:\/\/[^\s"<>]+$/.test(v) ? v.slice(0, 2000) : undefined);

/** One API result as a catalog item, or null when its licence is not one we can name. */
export const toItem = (result, kind, checkedAt) => {
  const code = String(result?.license ?? '').toLowerCase();
  const license = code === 'cc0' ? 'CC0' : code === 'pdm' ? 'PDM' : `CC-${code}`;
  const version = plain(result?.license_version);
  if (!parseLicense({license, version}) || !web(result.url) || !plain(result.id)) return null;
  const sourcePage = web(result.foreign_landing_url);
  return {
    kind, title: plain(result.title) ?? 'Untitled', tags: (result.tags ?? []).map((t) => plain(t?.name)).filter(Boolean).slice(0, 20), downloadUrl: web(result.url), ...(web(result.thumbnail) ? {thumbnailUrl: web(result.thumbnail)} : {}),
    rights: {
      license, version, type: kind, provider: 'openverse', itemId: plain(result.id), title: plain(result.title), creator: plain(result.creator), sourcePage,
      attribution: plain(result.attribution), modifications: [], limitations: [],
      evidence: {url: web(result.license_url) ?? sourcePage, checkedAt, method: 'reported by the Openverse API, not confirmed at the source'},
      ...(result.width ? {width: result.width, height: result.height} : {}), ...(result.duration ? {duration: result.duration / 1000} : {}),
    },
  };
};

export const openverse = ({fetch, lookup, now = () => new Date().toISOString()} = {}) => ({
  id: 'openverse',
  kinds: ['image', 'audio'],
  async search(query, {kind = 'image', intent = {}, limit = 10, allowNetwork, signal} = {}) {
    allowed(allowNetwork);
    if (!TYPES[kind]) throw new EngineError('UNSUPPORTED', 'Openverse offers images and audio only');
    const url = new URL(`https://${API}/v1/${kind === 'image' ? 'images' : 'audio'}/`);
    url.searchParams.set('q', String(query).slice(0, 200));
    url.searchParams.set('page_size', String(Math.max(1, Math.min(20, limit))));
    const wanted = [intent.commercial !== false && 'commercial', intent.modify !== false && 'modification'].filter(Boolean);
    if (wanted.length) url.searchParams.set('license_type', wanted.join(','));
    const {data} = await safeFetch(url, {allowHosts: [API], types: ['application/json'], maxBytes: 2 * 1024 ** 2, fetch, lookup, signal});
    const body = JSON.parse(data.toString('utf8'));
    return (Array.isArray(body?.results) ? body.results : []).map((r) => toItem(r, kind, now())).filter(Boolean);
  },
  /** Saves the file into `dir` under its hash. Import it with engine.importAsset, which checks the content. */
  async download(item, {dir, allowNetwork, allowHosts = DOWNLOAD_HOSTS, signal} = {}) {
    allowed(allowNetwork);
    const types = TYPES[item?.kind];
    if (!types || !dir) throw new EngineError('BAD_REQUEST', 'download needs an image or audio item and a folder');
    const {data, type} = await safeFetch(item.downloadUrl, {allowHosts, types: Object.keys(types), maxBytes: MAX[item.kind], fetch, lookup, signal});
    const sha256 = createHash('sha256').update(data).digest('hex');
    mkdirSync(dir, {recursive: true});
    const file = path.join(dir, `${sha256.slice(0, 16)}${types[type]}`);
    writeFileSync(file, data);
    return {file, sha256, rights: {...item.rights, hash: sha256}};
  },
});
