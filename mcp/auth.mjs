// Verifies access tokens (signed JWTs) from one configured issuer. This server never issues or stores tokens.
import {createHash, createPublicKey, verify as verifySignature} from 'node:crypto';

const ALGORITHMS = {
  RS256: {hash: 'sha256', kty: 'RSA'},
  ES256: {hash: 'sha256', kty: 'EC', options: {dsaEncoding: 'ieee-p1363'}},
  EdDSA: {hash: null, kty: 'OKP'},
};
const SKEW_SECONDS = 60;
const REFRESH_MS = 60_000;
const MAX_TOKEN = 8192;

export class AuthError extends Error {
  constructor(reason) { super(reason); this.name = 'AuthError'; }
}

const part = (text) => {
  try {
    const value = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* not JSON */ }
  throw new AuthError('the token is malformed');
};

export const fetchJwks = async (uri) => {
  const response = await fetch(uri, {redirect: 'error', signal: AbortSignal.timeout(5000)});
  if (!response.ok) throw new Error(`the key set answered ${response.status}`);
  const text = await response.text();
  if (text.length > 256 * 1024) throw new Error('the key set is too large');
  return JSON.parse(text);
};

/** A stable folder-safe name for a tenant. Claim values never reach a path. */
export const tenantKey = (issuer, value) => createHash('sha256').update(`${issuer}\0${value}`).digest('hex').slice(0, 32);

export const createVerifier = ({issuer, audience, jwksUri, tenantClaim = 'sub', fetchKeys = fetchJwks, now = Date.now}) => {
  let keys = [];
  let fetched = -Infinity;
  let loading;
  // Refetched only for an unknown key id, and not more than once a minute, so bad tokens cannot flood the issuer.
  const refresh = () => (loading ??= (async () => {
    fetched = now();
    try { keys = (await fetchKeys(jwksUri))?.keys ?? []; } finally { loading = undefined; }
  })());
  const find = async ({kid, alg}) => {
    const match = () => keys.find((k) => k.kid === kid && k.kty === ALGORITHMS[alg].kty && (!k.alg || k.alg === alg) && (!k.use || k.use === 'sig'));
    if (!match() && (loading || now() - fetched >= REFRESH_MS)) await refresh().catch((error) => { console.error(`signing keys: ${error.message}`); });
    return match();
  };

  return async (token) => {
    if (typeof token !== 'string' || token.length > MAX_TOKEN) throw new AuthError('the token is malformed');
    const pieces = token.split('.');
    if (pieces.length !== 3) throw new AuthError('the token is malformed');
    const header = part(pieces[0]);
    if (!Object.hasOwn(ALGORITHMS, header.alg) || header.crit) throw new AuthError('the signing algorithm is not accepted');
    const jwk = await find(header);
    if (!jwk) throw new AuthError('the signing key is unknown');
    const {hash, options} = ALGORITHMS[header.alg];
    let valid = false;
    try {
      valid = verifySignature(hash, Buffer.from(`${pieces[0]}.${pieces[1]}`), {key: createPublicKey({key: jwk, format: 'jwk'}), ...options}, Buffer.from(pieces[2], 'base64url'));
    } catch { /* an unusable key is a failed check */ }
    if (!valid) throw new AuthError('the signature is not valid');
    const claims = part(pieces[1]);
    const seconds = now() / 1000;
    if (claims.iss !== issuer) throw new AuthError('the issuer does not match');
    if (![claims.aud].flat().includes(audience)) throw new AuthError('the token is for another service');
    if (!Number.isFinite(claims.exp) || claims.exp <= seconds - SKEW_SECONDS) throw new AuthError('the token has expired');
    if (claims.nbf !== undefined && !(claims.nbf <= seconds + SKEW_SECONDS)) throw new AuthError('the token is not valid yet');
    const tenant = claims[tenantClaim];
    if (typeof claims.sub !== 'string' || !claims.sub || typeof tenant !== 'string' || !tenant) throw new AuthError('the token names no subject or tenant');
    const scopes = typeof claims.scope === 'string' ? claims.scope.split(' ') : Array.isArray(claims.scp) ? claims.scp : [];
    return {tenant: tenantKey(issuer, tenant), subject: tenantKey(issuer, claims.sub), scopes: scopes.filter((s) => typeof s === 'string')};
  };
};
