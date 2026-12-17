// Google OAuth for an installed app (PKCE, loopback redirect). Format from the native-app guide, read 2026-12-17.
// No listener and no token storage here: both are needed before real use.
import {createHash, randomBytes} from 'node:crypto';
import {AuthError, TransientError} from '../adapters/errors.mjs';
import {json} from './gate.mjs';

export const SCOPES = {youtube: 'https://www.googleapis.com/auth/youtube.force-ssl', gmail: 'https://www.googleapis.com/auth/gmail.send'};
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export const authRequest = ({clientId, redirectUri, scope}) => {
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(redirectUri)) throw new AuthError('The redirect must be this computer (127.0.0.1).');
  const verifier = randomBytes(48).toString('base64url');
  const state = randomBytes(24).toString('base64url');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope, state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256'});
  return {url: url.href, verifier, state};
};

const tokenCall = async (send, fields) => {
  let res;
  try {
    res = await send({method: 'POST', url: TOKEN_URL, headers: {'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(fields).toString()});
  } catch { throw new TransientError('Could not reach the Google sign-in service'); }
  const data = json(res.body);
  if (res.status === 200 && data.access_token) return data;
  if (res.status >= 500 || res.status === 429) throw new TransientError(`Google sign-in service answered ${res.status}`);
  // Only the short error code is kept: the rest of the reply is never logged.
  throw new AuthError(`Sign in to Google again (${/^[a-z_]+$/.test(data.error) ? data.error : res.status})`);
};

export const exchangeCode = (send, {clientId, clientSecret, code, verifier, redirectUri}) => tokenCall(send, {
  client_id: clientId, ...(clientSecret ? {client_secret: clientSecret} : {}), code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirectUri,
});

/** Returns access tokens, refreshing a minute before they run out. Tokens stay in memory. */
export const tokenSource = (send, {clientId, clientSecret, refreshToken, now = Date.now}) => {
  let cached;
  return async (renew = false) => {
    if (!renew && cached && now() < cached.until) return cached.value;
    const token = await refreshToken();
    if (!token) throw new AuthError('Not signed in to Google');
    const data = await tokenCall(send, {client_id: clientId, ...(clientSecret ? {client_secret: clientSecret} : {}), grant_type: 'refresh_token', refresh_token: token});
    cached = {value: data.access_token, until: now() + (Number(data.expires_in || 0) - 60) * 1000};
    return cached.value;
  };
};
