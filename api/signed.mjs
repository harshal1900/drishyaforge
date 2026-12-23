// Short-lived, scoped file links: an HMAC over exactly what may be done, by which tenant, until when. The link is
// the credential, so it is never logged. It cannot be revoked before it expires; keep lifetimes short.
import {createHmac, randomBytes, timingSafeEqual} from 'node:crypto';

export const MAX_TTL_SECONDS = 900;

export const createSigner = (secret, {now = Date.now} = {}) => {
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error('the link signing secret needs at least 32 bytes');
  const mac = (text) => createHmac('sha256', secret).update(`df-link-v1\0${text}`).digest();
  const spent = new Map(); // id → expiry, for links that work once. One process only.
  return {
    sign(claims, ttlSeconds = 300) {
      const expires = Math.floor(now() / 1000) + Math.min(Math.max(1, ttlSeconds), MAX_TTL_SECONDS);
      const text = Buffer.from(JSON.stringify({...claims, exp: expires, id: randomBytes(12).toString('base64url')})).toString('base64url');
      return {token: `${text}.${mac(text).toString('base64url')}`, expiresAt: new Date(expires * 1000).toISOString()};
    },
    /** The claims of a genuine, unexpired link for `op`, or null. */
    verify(token, op) {
      const [text, given, extra] = String(token).split('.');
      if (!text || !given || extra !== undefined) return null;
      const expected = mac(text);
      const actual = Buffer.from(given, 'base64url');
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
      const claims = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
      return claims.op === op && claims.exp > now() / 1000 ? claims : null;
    },
    /** True the first time only. */
    spend({id, exp}) {
      for (const [old, until] of spent) if (until <= now() / 1000) spent.delete(old);
      if (spent.has(id)) return false;
      spent.set(id, exp);
      return true;
    },
  };
};
