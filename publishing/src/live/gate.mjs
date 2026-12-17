// Live adapters are off unless the owner turns each one on. Two separate switches must agree, and both are
// checked again before every request. Nothing in this folder can reach the internet by itself: there is no
// built-in transport, and the application does not load these files.
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {refuse} from '../util.mjs';

export const liveGate = ({env = process.env, home, service}) => () => {
  if (env.DRISHYAFORGE_PUBLISH_MODE !== 'live') refuse(`Live ${service} is off: DRISHYAFORGE_PUBLISH_MODE is not "live".`);
  let config = {};
  try { config = JSON.parse(readFileSync(path.join(home, 'live.json'), 'utf8')); } catch { /* no file means off */ }
  if (config[service] !== true) refuse(`Live ${service} is off: it is not switched on in live.json in the private data folder.`);
};

/** transport({method, url, headers, body}) resolves to {status, headers, body}. It must NOT follow redirects. */
export const gated = (gate, transport) => {
  if (typeof gate !== 'function' || typeof transport !== 'function') refuse('A live adapter needs a gate and a transport.');
  gate();
  return (request) => { gate(); return transport(request); };
};

export const json = (text) => { try { return JSON.parse(text); } catch { return {}; } };
