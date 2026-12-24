// What an embedding application writes to a response itself is filtered like everything else, by default. JSON loses
// provider costs and usage, text loses amounts, pictures, sound, video and fonts pass through, and anything else is
// not sent. The handler gets this stand-in instead of the real response, so there is no unfiltered way out of it.
import {validateHeaderName, validateHeaderValue} from 'node:http';
import {Writable} from 'node:stream';
import {redactCosts, redactText} from '../engine/costs.mjs';

const MEDIA = /^(?:(?:video|audio|font)\/|image\/(?:png|jpeg|webp|gif)\b)/;
const JSON_TYPE = /^application\/(?:[\w.-]+\+)?json\b/;
const TEXT = /^(?:text\/(?:plain|html|css|javascript|vtt)|application\/javascript)\b/;
/** Text that names a cost field is data this filter cannot take apart, such as a list of JSON lines. */
const NAMES_COSTS = /[A-Za-z]*(?:Usd|USD)\b|providerUsage|jobUsage/;
const HEADERS = /^(?:content-(?:type|length|disposition|range|language)|accept-ranges|cache-control|connection|etag|expires|last-modified|link|location|retry-after|set-cookie|vary|www-authenticate)$/;
const MAX_FILTERED_BYTES = 16 * 1024 ** 2;

export const guardResponse = (res) => {
  const headers = new Map();
  const chunks = [];
  let size = 0, mode, refused = false;

  const type = () => String(headers.get('content-type') ?? '').trim().toLowerCase();
  const sendHead = (status, extra = {}) => {
    for (const [name, value] of headers) if (HEADERS.test(name)) res.setHeader(name, value);
    res.writeHead(status, extra);
  };
  const refuse = (why) => {
    refused = true;
    chunks.length = 0;
    console.error(`a response was withheld because it could not be filtered for provider costs: ${why}`);
    const body = JSON.stringify({error: {code: 'INTERNAL', message: 'something went wrong on the server'}});
    res.writeHead(500, {'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store'});
    res.end(body);
  };
  const filtered = (bytes) => {
    const text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    if (JSON_TYPE.test(type()) || /^\s*[[{]/.test(text)) {
      try {
        const value = redactCosts(JSON.parse(text));
        return JSON.stringify(value);
      } catch (error) {
        if (JSON_TYPE.test(type())) throw error;
      }
    }
    if (NAMES_COSTS.test(text)) throw new Error('the text names cost fields');
    return redactText(text);
  };

  const guard = new Writable({
    write(chunk, encoding, done) {
      mode ??= MEDIA.test(type()) ? 'pass' : !type() || JSON_TYPE.test(type()) || TEXT.test(type()) ? 'filter' : 'refuse';
      if (refused) return done();
      if (mode === 'refuse') { refuse(`content type "${type().slice(0, 80)}"`); return done(); }
      if (mode === 'pass') {
        if (!res.headersSent) sendHead(this.statusCode);
        return res.write(chunk, encoding, done);
      }
      if ((size += chunk.length) > MAX_FILTERED_BYTES) { refuse('it is too large'); return done(); }
      chunks.push(chunk);
      return done();
    },
    final(done) {
      if (refused) return done();
      if (mode === 'pass') { res.end(); return done(); }
      // A status or header the real response will not take must not leave the caller waiting.
      try { finish(); } catch (error) { if (res.headersSent) res.destroy(); else refuse(error.message); }
      return done();
    },
  });
  const finish = () => {
    if (!size) {
      // Nothing was written: a redirect, a HEAD answer or an empty one. A length of filtered text is not repeated.
      if (!MEDIA.test(type())) headers.delete('content-length');
      sendHead(guard.statusCode);
      res.end();
      return;
    }
    const body = filtered(Buffer.concat(chunks));
    headers.set('content-length', Buffer.byteLength(body));
    sendHead(guard.statusCode);
    res.end(body);
  };
  guard.statusCode = 200;
  guard.started = false;
  // Refused at the call, as the real response does.
  guard.setHeader = (name, value) => { validateHeaderName(name); validateHeaderValue(name, value); headers.set(String(name).toLowerCase(), value); return guard; };
  guard.appendHeader = (name, value) => {
    const before = guard.getHeader(name);
    return guard.setHeader(name, before === undefined ? value : [before, value].flat());
  };
  guard.setHeaders = (given) => { for (const [name, value] of given) guard.setHeader(name, value); return guard; };
  guard.getHeaderNames = () => [...headers.keys()];
  // Nothing leaves before the whole answer has been read, so this only counts as having answered.
  guard.flushHeaders = () => { guard.started = true; };
  guard.getHeader = (name) => headers.get(String(name).toLowerCase());
  guard.hasHeader = (name) => headers.has(String(name).toLowerCase());
  guard.removeHeader = (name) => { headers.delete(String(name).toLowerCase()); };
  guard.getHeaders = () => Object.fromEntries(headers);
  guard.writeHead = (status, reason, given) => {
    guard.statusCode = status;
    guard.started = true;
    // The forms Node takes: an object, a flat [name, value, …] list or a list of pairs, with or without a reason.
    const found = (typeof reason === 'string' ? given : given ?? reason) ?? {};
    if (!Array.isArray(found)) for (const [name, value] of Object.entries(found)) guard.setHeader(name, value);
    else {
      const list = found.flat();
      for (let i = 0; i < list.length; i += 2) guard.removeHeader(list[i]);
      for (let i = 0; i < list.length; i += 2) guard.appendHeader(list[i], list[i + 1]);
    }
    return guard;
  };
  for (const name of ['write', 'end']) {
    const own = guard[name].bind(guard);
    guard[name] = (...args) => {
      guard.started = true;
      // A second end() leaves a real response whole; here it would destroy the answer still being written.
      if (!guard.writableEnded) return own(...args);
      const done = args.at(-1);
      if (typeof done === 'function') process.nextTick(done, new Error('write after end'));
      return name === 'write' ? false : guard;
    };
  }
  Object.defineProperty(guard, 'headersSent', {get: () => guard.started});
  guard.on('error', () => {});
  // A source that failed, or an application that gave up, ends the connection instead of leaving it open.
  guard.once('close', () => { if (!guard.writableEnded && !res.writableEnded) res.destroy(); });
  res.once('close', () => { if (!guard.writableFinished) guard.destroy(); });
  return guard;
};
