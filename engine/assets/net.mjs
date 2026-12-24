// The only way the asset layer touches the network. https only, to allowlisted hosts, never to a private or
// local address, checked again on every redirect, with size and type limits. The default transport connects to
// the address that was checked, so DNS cannot be switched between the check and the request.
import {lookup as dnsLookup} from 'node:dns/promises';
import https from 'node:https';
import {BlockList, isIPv4} from 'node:net';
import {EngineError} from '../schema.mjs';

const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) blocked.addSubnet(net, bits, 'ipv4');
// Only global unicast IPv6 is allowed, less the ranges that wrap IPv4 or are documentation.
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]]) blocked.addSubnet(net, bits, 'ipv6');

export const isPublicAddress = (address) => (isIPv4(address) ? !blocked.check(address, 'ipv4') : global6.check(address, 'ipv6') && !blocked.check(address, 'ipv6'));

const refuse = (message) => new EngineError('FETCH_REFUSED', message);

const pinnedFetch = (url, {signal, addresses, headers}) => new Promise((resolve, reject) => {
  const lookup = (host, options, callback) => (options?.all ? callback(null, addresses) : callback(null, addresses[0].address, addresses[0].family));
  const request = https.request(url, {agent: false, lookup, signal, headers: {'user-agent': 'DrishyaForge', ...headers}}, (response) =>
    resolve({status: response.statusCode, headers: {get: (name) => response.headers[name.toLowerCase()] ?? null}, body: response}));
  request.setTimeout(30_000, () => request.destroy(new Error('timed out')));
  request.on('error', reject);
  request.end();
});

const check = async (url, allowHosts, lookup) => {
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) throw refuse('only plain https addresses are allowed');
  if (!allowHosts.includes(url.hostname)) throw refuse(`"${url.hostname}" is not an allowed host`);
  const addresses = await lookup(url.hostname, {all: true});
  if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) throw refuse(`"${url.hostname}" resolves to a local or private address`);
  return addresses;
};

/** Returns {data, type, url}. `fetch` and `lookup` are injectable. `headers` are for identifying the client, never secrets: they follow redirects. */
export const safeFetch = async (address, {allowHosts, types, maxBytes, fetch = pinnedFetch, lookup = dnsLookup, signal, maxRedirects = 3, headers}) => {
  let url = new URL(address);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const addresses = await check(url, allowHosts, lookup);
    const response = await fetch(url.href, {redirect: 'manual', signal, addresses, ...(headers ? {headers} : {})});
    const drop = () => { response.body?.destroy?.(); };
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const next = response.headers.get('location');
      drop();
      if (!next) throw refuse('a redirect without an address');
      url = new URL(next, url);
      continue;
    }
    if (response.status !== 200) { drop(); throw Object.assign(new EngineError('FETCH_FAILED', `the server answered ${response.status}`), {status: response.status}); }
    const type = String(response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!types.includes(type)) { drop(); throw refuse(`content type "${type}" is not expected`); }
    if (Number(response.headers.get('content-length') ?? 0) > maxBytes) { drop(); throw refuse('the file is too large'); }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > maxBytes) { drop(); throw refuse('the file is too large'); }
      chunks.push(Buffer.from(chunk));
    }
    return {data: Buffer.concat(chunks), type, url: url.href};
  }
  throw refuse('too many redirects');
};
