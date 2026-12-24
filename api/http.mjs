// Small node:http helpers: security headers, bounded bodies, path-confined files with Range support.
import {createReadStream, createWriteStream, lstatSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {checkDisk, MIN_FREE_BYTES} from '../engine/limits.mjs';
import {EngineError} from '../engine/schema.mjs';

export const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/** Upload extensions. SVG and HTML are left out because a browser would run them. */
export const MIME = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.ogg': 'audio/ogg',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8', '.vtt': 'text/vtt; charset=utf-8', '.json': 'application/json',
};

export const fail = (code, message) => { throw new EngineError(code, message); };

/** The file name an upload is stored under: only the base name survives, and only an accepted extension. */
export const uploadName = (name) => {
  const extension = path.extname(name).toLowerCase();
  if (!Object.hasOwn(MIME, extension)) fail('BAD_SOURCE', `this file type is not accepted: ${extension || 'no extension'}`);
  const stem = name.slice(0, -extension.length).split(/[\\/]/).at(-1).replace(/[^\p{L}\p{N} ._-]+/gu, '_').replace(/^\.+/, '').slice(0, 80) || 'upload';
  return stem + extension;
};

export const sendJson = (res, status, value) => {
  // `res.redact` is set for hosted callers who may not see what the operator pays providers (engine/costs.mjs).
  const body = JSON.stringify(res.redact && value !== undefined ? res.redact(value) : value);
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store'});
  res.end(body);
};

export const sendText = (res, type, text, filename) => {
  res.writeHead(200, {'Content-Type': type, 'Content-Length': Buffer.byteLength(text), 'Cache-Control': 'no-store',
    ...(filename ? {'Content-Disposition': `attachment; filename="${filename}"`} : {})});
  res.end(text);
};

export const readJsonBody = async (req, maxBytes = 1024 * 1024) => {
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) fail('UNSUPPORTED_TYPE', 'send application/json');
  if (Number(req.headers['content-length']) > maxBytes) fail('PAYLOAD_TOO_LARGE', 'the request is too large');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) fail('PAYLOAD_TOO_LARGE', 'the request is too large');
    chunks.push(chunk);
  }
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8'), (key, v) => (key === '__proto__' ? fail('BAD_REQUEST', 'forbidden key') : v));
  } catch (error) {
    if (error instanceof EngineError) throw error;
    fail('BAD_REQUEST', 'the body is not valid JSON');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('BAD_REQUEST', 'the body must be a JSON object');
  return value;
};

/**
 * Reads and discards what is left of a refused request, so the client can read the answer. Closing a socket that
 * still has unread bytes sends a reset, which on Windows loses the response (ECONNRESET). Bounded in bytes and time;
 * resolves false when the client should be cut off instead.
 */
export const drain = (req, maxBytes = 8 * 1024 ** 2, ms = 5000) => new Promise((resolve) => {
  if (req.complete || req.destroyed) return resolve(req.complete);
  if (Number(req.headers['content-length']) > maxBytes) return resolve(false);
  let size = 0;
  const done = (value) => { clearTimeout(timer); req.removeAllListeners('data'); resolve(value); };
  const timer = setTimeout(done, ms, false);
  req.on('data', (chunk) => { if ((size += chunk.length) > maxBytes) done(false); });
  req.once('end', () => done(true)).once('error', () => done(false)).once('aborted', () => done(false));
  req.resume();
});

/** Room is taken this much at a time for an upload that does not say its size. */
const UPLOAD_STEP = 8 * 1024 ** 2;

/**
 * Streams an upload to `file`, stopping as soon as it passes the limit. The temporary disk must keep its free space,
 * and `hold(bytes)`, when given, takes quota room first, so uploads arriving together cannot pass it between them.
 * The room is let go once the file has arrived: the import takes its own.
 */
export const streamToFile = async (req, file, maxBytes, {hold} = {}) => {
  const declared = Number(req.headers['content-length']) || 0;
  if (declared > maxBytes) fail('PAYLOAD_TOO_LARGE', `files are limited to ${maxBytes} bytes`);
  const spare = Number(process.env.DRISHYAFORGE_MIN_FREE_BYTES ?? MIN_FREE_BYTES);
  const held = [];
  let size = 0, room = 0;
  const take = (bytes) => {
    checkDisk(path.dirname(file), {need: spare + bytes});
    const taken = hold?.(bytes);
    if (taken) held.push(taken);
    room += bytes;
  };
  try {
    take(declared);
    const limit = new Transform({
      transform(chunk, _encoding, done) {
        size += chunk.length;
        if (size > maxBytes) return done(new EngineError('PAYLOAD_TOO_LARGE', `files are limited to ${maxBytes} bytes`));
        try { while (size > room) take(UPLOAD_STEP); } catch (error) { return done(error); }
        return done(null, chunk);
      },
    });
    await pipeline(req, limit, createWriteStream(file, {flags: 'wx', mode: 0o600}));
    return size;
  } finally {
    for (const taken of held) taken.release();
  }
};

/** A regular file that really lies inside `root`, or NOT_FOUND. Links are refused. */
export const confined = (root, file) => {
  try {
    const stat = lstatSync(file);
    if (stat.isFile() && realpathSync(file).startsWith(realpathSync(root) + path.sep)) return {file, size: stat.size};
  } catch { /* missing */ }
  return fail('NOT_FOUND', 'no such file');
};

/** One `bytes=` range as {start,end}; null when there is no usable header; false when it cannot be satisfied. */
export const parseRange = (header, size) => {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start > end || start >= size ? false : {start, end};
};

export const sendFile = async (req, res, {file, size}, {download = false} = {}) => {
  const extension = path.extname(file).toLowerCase();
  const type = MIME[extension] ?? 'application/octet-stream';
  const inline = !download && /^(video|audio|image)\//.test(type);
  const name = path.basename(file).replace(/[^\w.-]+/g, '_');
  const headers = {'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`};
  const range = parseRange(req.headers.range, size);
  if (range === false) { res.writeHead(416, {'Content-Range': `bytes */${size}`}); return res.end(); }
  const {start, end} = range ?? {start: 0, end: size - 1};
  res.writeHead(range ? 206 : 200, {...headers, 'Content-Length': size ? end - start + 1 : 0, ...(range ? {'Content-Range': `bytes ${start}-${end}/${size}`} : {})});
  if (req.method === 'HEAD' || !size) return res.end();
  // A player that seeks closes the connection early; that is not an error.
  await pipeline(createReadStream(file, {start, end}), res).catch(() => {});
};
