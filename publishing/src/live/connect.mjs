// Connect and disconnect a Google account: installed-app flow with PKCE, state and a one-time listener on this computer.
import {chmodSync, readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import path from 'node:path';
import {refuse} from '../util.mjs';
import {authRequest, exchangeCode} from './oauth.mjs';

/** The client file downloaded from Google Cloud, kept in the private data folder only. */
export const loadClient = (home) => {
  const file = path.join(home, 'google-client.json');
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8')); } catch { refuse(`Put the downloaded Google client file at ${file}`); }
  if (!data.installed?.client_id) refuse('That client file is not for a "Desktop app".');
  chmodSync(file, 0o600);
  return {clientId: data.installed.client_id, clientSecret: data.installed.client_secret};
};

const equal = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const revokeToken = (send, token) => send({method: 'POST', url: 'https://oauth2.googleapis.com/revoke', headers: {'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({token}).toString()});

/** Waits for Google to send the browser back. Requests without the right state are turned away and ignored. */
const waitForCode = async ({clientId, scope, show, signal, timeoutMs}) => {
  let settle;
  const result = new Promise((resolve, reject) => { settle = {resolve, reject}; });
  result.catch(() => {});
  let host;
  let auth;
  const server = createServer((req, res) => {
    const say = (status, text) => { res.writeHead(status, {'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', connection: 'close'}); res.end(text); };
    const url = new URL(req.url, `http://${host}`);
    if (req.method !== 'GET' || req.headers.host !== host || url.pathname !== '/') return say(404, 'Not found.');
    if (!equal(Buffer.from(url.searchParams.get('state') ?? '').toString(), auth.state)) return say(400, 'This request did not come from the sign-in you started. It was ignored.');
    const code = url.searchParams.get('code');
    if (!code) { say(200, 'Sign-in was not completed. You can close this tab.'); return settle.reject(new Error('Sign-in was refused or cancelled in the browser')); }
    say(200, 'Signed in. You can close this tab and return to the terminal.');
    settle.resolve(code);
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  host = `127.0.0.1:${server.address().port}`;
  const redirectUri = `http://${host}`;
  auth = authRequest({clientId, redirectUri, scope});
  const stop = () => settle.reject(new Error('Sign-in cancelled'));
  const timer = setTimeout(() => settle.reject(new Error('Sign-in timed out')), timeoutMs);
  signal?.addEventListener('abort', stop);
  try {
    if (signal?.aborted) stop();
    else show(auth.url);
    return {code: await result, verifier: auth.verifier, redirectUri};
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
    server.close();
    server.closeAllConnections();
  }
};

export const signIn = async ({client, send, tokens, scope, show, signal, timeoutMs = 300_000}) => {
  const {code, verifier, redirectUri} = await waitForCode({clientId: client.clientId, scope, show, signal, timeoutMs});
  if (signal?.aborted) throw new Error('Sign-in cancelled');
  const data = await exchangeCode(send, {...client, code, verifier, redirectUri});
  if (!data.refresh_token) refuse('Google did not return a lasting sign-in. Nothing was stored.');
  // People may untick permissions on Google's screen, so check what was actually granted.
  if (!String(data.scope ?? '').split(' ').includes(scope)) {
    await revokeToken(send, data.refresh_token).catch(() => {});
    refuse('The upload permission was not granted. Nothing was stored.');
  }
  await tokens.set(data.refresh_token);
};

export const disconnect = async ({send, tokens, forget = false}) => {
  const token = await tokens.get();
  if (!token) return 'Not connected: nothing to remove.';
  let status;
  try { status = (await revokeToken(send, token)).status; } catch { status = 0; }
  if (status !== 200 && status !== 400 && !forget) refuse(`Google did not confirm the revocation (${status || 'no answer'}). The sign-in is kept so you can try again, or use --forget.`);
  await tokens.delete();
  if (status === 200) return 'Access revoked at Google and removed from this computer.';
  if (status === 400) return 'Google says the sign-in was already invalid. Removed from this computer.';
  return 'Removed from this computer only. Also remove access at https://myaccount.google.com/permissions';
};
