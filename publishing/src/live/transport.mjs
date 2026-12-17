// The only code here that can reach the internet. It refuses everything that is not on the list it was given,
// and it checks the gate again before every request. Redirects are never followed (308 means "continue").
import {refuse} from '../util.mjs';

const HOSTS = new Set(['oauth2.googleapis.com', 'youtube.googleapis.com', 'www.googleapis.com']);

/** Sign-in requests only. */
export const oauthOnly = (req, url) => req.method === 'POST' && url.hostname === 'oauth2.googleapis.com' && ['/token', '/revoke'].includes(url.pathname);

/** A private video and its thumbnail, and nothing else: no publishing, scheduling, commenting or deleting. */
export const privateUploadOnly = (req, url) => {
  if (url.hostname === 'oauth2.googleapis.com') return false;
  if (url.pathname === '/upload/youtube/v3/thumbnails/set') return req.method === 'POST';
  if (url.pathname !== '/upload/youtube/v3/videos') return false;
  if (req.method === 'PUT') return url.searchParams.has('upload_id');
  if (req.method !== 'POST' || url.searchParams.get('uploadType') !== 'resumable') return false;
  try {
    const {status} = JSON.parse(req.body);
    return status.privacyStatus === 'private' && !('publishAt' in status);
  } catch { return false; }
};

export const networkTransport = ({gate, allow, fetchImpl = globalThis.fetch, timeoutMs = 120_000}) => {
  if (typeof gate !== 'function' || typeof allow !== 'function') refuse('A network transport needs a gate and a list of allowed requests.');
  return async (req) => {
    gate();
    const url = new URL(req.url);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !HOSTS.has(url.hostname) || !allow(req, url)) refuse(`Request not allowed: ${req.method} ${url.hostname}${url.pathname}`);
    const res = await fetchImpl(url.href, {method: req.method, headers: req.headers, body: req.body, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs)});
    return {status: res.status, headers: Object.fromEntries(res.headers), body: await res.text()};
  };
};
