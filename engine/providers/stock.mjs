// Stock media search. Each result carries the licence it is offered under and a download address on a known host.
// Pexels and Pixabay request and licence terms checked against their public pages on 2026-12-23. Never sent.
import {openverse, DOWNLOAD_HOSTS} from '../assets/openverse.mjs';
import {requestJson} from './http.mjs';

const plain = (v) => (typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 300) : '');
const https = (v) => (typeof v === 'string' && /^https:\/\/[^\s"<>]+$/.test(v) ? v : undefined);
/** The largest MP4 not wider than full HD. */
const bestVideo = (files) => files.filter((f) => https(f.url) && f.width > 0 && f.width <= 1920).sort((a, b) => b.width - a.width)[0];

const item = ({provider, kind, id, title, url, thumbnailUrl, page, creator, license, licenseUrl, limitations, width, height, duration, now}) => (url && page && id ? {
  provider, kind, ref: `${provider}:${kind}:${id}`, title: title || `${license} ${kind} ${id}`, downloadUrl: url, ...(https(thumbnailUrl) ? {thumbnailUrl} : {}),
  rights: {
    status: 'licensed', license: 'CUSTOM', terms: {commercial: true, modify: true, redistribute: true, attributionRequired: false},
    type: kind, provider, itemId: `${kind}-${id}`, title, creator, sourcePage: page,
    attribution: `${kind} by ${creator || 'unknown creator'} on ${provider === 'pexels' ? 'Pexels' : 'Pixabay'}`,
    evidence: {url: licenseUrl, checkedAt: now, method: `${license}; the item was returned by the provider's API`},
    modifications: [], limitations, ...(width ? {width, height} : {}), ...(duration ? {duration} : {}),
  },
} : null);

const PEXELS_LIMITS = ['do not sell or redistribute unaltered copies, including on stock or wallpaper services', 'no use in a trademark, and no implied endorsement by people or brands shown', 'the API guidelines ask for a visible link to Pexels and credit where possible'];
const PIXABAY_LIMITS = ['do not sell or distribute the file as it is', 'recognisable trademarks, brands or people may need separate permission', 'no use in a trademark'];

export const pexels = ({key, fetch, sleep, timeoutMs, now = () => new Date().toISOString()}) => ({
  id: 'pexels', kinds: ['image', 'video'], hosts: ['images.pexels.com', 'videos.pexels.com'],
  async search(query, {kind = 'image', limit = 10, signal} = {}) {
    const url = new URL(kind === 'video' ? 'https://api.pexels.com/v1/videos/search' : 'https://api.pexels.com/v1/search');
    url.searchParams.set('query', query);
    url.searchParams.set('per_page', String(limit));
    const {body} = await requestJson(url.href, {headers: {authorization: key}, signal, fetch, sleep, timeoutMs});
    const shared = {provider: 'pexels', license: 'Pexels License', licenseUrl: 'https://www.pexels.com/license/', limitations: PEXELS_LIMITS, now: now()};
    if (kind === 'video') {
      return (body.videos ?? []).map((v) => {
        const file = bestVideo((v.video_files ?? []).filter((f) => f.file_type === 'video/mp4').map((f) => ({url: f.link, width: f.width, height: f.height})));
        return item({...shared, kind, id: v.id, thumbnailUrl: v.image, url: file?.url, width: file?.width, height: file?.height, duration: v.duration, page: https(v.url), creator: plain(v.user?.name), title: ''});
      }).filter(Boolean);
    }
    return (body.photos ?? []).map((p) => item({...shared, kind, id: p.id, thumbnailUrl: p.src?.tiny, url: https(p.src?.large2x ?? p.src?.original), page: https(p.url), creator: plain(p.photographer), title: plain(p.alt)})).filter(Boolean);
  },
});

export const pixabay = ({key, fetch, sleep, timeoutMs, now = () => new Date().toISOString()}) => ({
  id: 'pixabay', kinds: ['image', 'video'], hosts: ['pixabay.com', 'cdn.pixabay.com'],
  async search(query, {kind = 'image', limit = 10, signal} = {}) {
    const url = new URL(kind === 'video' ? 'https://pixabay.com/api/videos/' : 'https://pixabay.com/api/');
    // Their API takes the key in the query; it is never written to an error or a record.
    url.searchParams.set('key', key);
    url.searchParams.set('q', query.slice(0, 100));
    url.searchParams.set('per_page', String(Math.max(3, limit)));
    url.searchParams.set('safesearch', 'true');
    const {body} = await requestJson(url.href, {signal, fetch, sleep, timeoutMs});
    const shared = {provider: 'pixabay', license: 'Pixabay Content License', licenseUrl: 'https://pixabay.com/service/license-summary/', limitations: PIXABAY_LIMITS, now: now()};
    return (body.hits ?? []).map((h) => {
      const file = kind === 'video' ? bestVideo(Object.values(h.videos ?? {})) : {url: https(h.largeImageURL)};
      return item({...shared, kind, id: h.id, thumbnailUrl: kind === 'video' ? h.videos?.tiny?.thumbnail : h.previewURL, url: file?.url, width: file?.width, height: file?.height, duration: kind === 'video' ? h.duration : undefined, page: https(h.pageURL), creator: plain(h.user), title: plain(h.tags)});
    }).filter(Boolean).slice(0, limit);
  },
});

/** The existing Openverse client in this shape. CC licences as it reports them, to be confirmed at the source. */
export const openverseStock = ({fetch, lookup, now} = {}) => {
  const client = openverse({fetch, lookup, ...(now ? {now} : {})});
  return {
    id: 'openverse', kinds: ['image', 'audio'], hosts: DOWNLOAD_HOSTS,
    async search(query, options) {
      return (await client.search(query, {...options, allowNetwork: true})).map((found) => ({
        ...found, provider: 'openverse', ref: `openverse:${found.kind}:${found.rights.itemId}`,
        rights: {status: ['CC0', 'PDM'].includes(found.rights.license) ? 'public-domain' : 'licensed', ...found.rights},
      }));
    },
  };
};

export const stockFromEnv = (id, env = {}, deps = {}) => {
  if (id === 'openverse') return openverseStock({fetch: deps.assetFetch, lookup: deps.lookup, now: deps.now});
  if (id === 'pexels') return env.PEXELS_API_KEY ? pexels({key: env.PEXELS_API_KEY, ...deps}) : null;
  if (id === 'pixabay') return env.PIXABAY_API_KEY ? pixabay({key: env.PIXABAY_API_KEY, ...deps}) : null;
  return null;
};
