// Local media providers: modules that put pictures or clips into an episode's assets/ folder. See docs/ENGINE_CONTRACT.md section 4.
//
// A provider is {kind, id, run(request)} where run returns {files: [{path, mediaType, width?, height?}], provenance: {title, author, source, license, origin}}.
// The engine, not the provider, decides what is acceptable: every file must be a regular file inside the asset destination,
// of an allowed type and size, and the result must pass the same media checks as any supplied picture (scripts/lib/media.mjs).
// This slice is local only. Providers that are paid or remote, and requests that carry credentials, are refused.
import {closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {mediaProblems, ORIGINS} from './media.mjs';
import {png} from './png.mjs';
import {redact, sha256} from './jobs.mjs';

export const MEDIA_TYPES = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm'};
export const MAX_BYTES = 64 * 1024 * 1024;
const KINDS = ['image', 'video'];
const CREDENTIAL_KEY = /(key|token|secret|password|credential|authorization)/i;

const registry = new Map();
export class ProviderError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (code, message) => { throw new ProviderError(code, message); };

/** How an adapter registers itself. Remote and paid providers are not accepted yet. */
export const registerProvider = (provider) => {
  if (!provider || !/^[\w-]+$/.test(provider.id ?? '')) fail('PROVIDER_INVALID', 'A provider needs an id of letters, digits, - and _');
  if (!KINDS.includes(provider.kind)) fail('PROVIDER_INVALID', `Provider ${provider.id}: kind must be ${KINDS.join(' or ')}`);
  if (typeof provider.run !== 'function') fail('PROVIDER_INVALID', `Provider ${provider.id}: run must be a function`);
  if (provider.paid || provider.remote) fail('PROVIDER_NOT_LOCAL', `Provider ${provider.id} is paid or remote; this version runs local providers only`);
  if (registry.has(provider.id)) fail('PROVIDER_INVALID', `Provider ${provider.id} is already registered`);
  registry.set(provider.id, provider);
  return provider;
};
export const unregisterProvider = (id) => registry.delete(id);
export const listProviders = () => [...registry.values()].map(({id, kind, capabilities}) => ({id, kind, capabilities: capabilities ?? {}}));

const inside = (parent, child) => { const r = path.relative(parent, child); return r !== '' && !r.startsWith('..') && !path.isAbsolute(r); };

const pngSize = (file) => {
  const head = Buffer.alloc(24);
  const fd = openSync(file, 'r');
  try { readSync(fd, head, 0, 24, 0); } finally { closeSync(fd); }
  return head.subarray(1, 4).toString() === 'PNG' ? {width: head.readUInt32BE(16), height: head.readUInt32BE(20)} : null;
};

/**
 * Runs a provider and records its output.
 * `request`: {name, prompt?, settings?}. `episodeDir`: the episode folder. `episode`: its id.
 * Output lands in assets/ (or a folder inside it) and is added to assets/provenance.json only if it passes every check;
 * otherwise nothing is kept and the previous record is restored.
 */
export const runProvider = async (id, request, {episodeDir, episode, destination = 'assets'}) => {
  const provider = registry.get(id) ?? fail('PROVIDER_UNKNOWN', `No provider "${id}" (${[...registry.keys()].join(', ') || 'none registered'})`);
  if (!/^[\w-]+$/.test(request?.name ?? '')) fail('REQUEST_INVALID', 'request.name must be letters, digits, - and _');
  const keys = (o) => (o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => [k, ...keys(v)]) : []);
  const bad = keys(request).find((k) => CREDENTIAL_KEY.test(k));
  if (bad) fail('CREDENTIAL_IN_REQUEST', `Requests must not carry credentials (found "${bad}"); adapters read them from the environment`);

  mkdirSync(path.join(episodeDir, 'assets'), {recursive: true});
  const root = realpathSync(episodeDir);
  const assets = realpathSync(path.join(episodeDir, 'assets'));
  const wanted = path.resolve(assets, path.relative('assets', destination));
  if (path.relative('assets', destination).startsWith('..') || path.isAbsolute(destination) || (wanted !== assets && !inside(assets, wanted))) fail('DESTINATION_OUTSIDE', `Destination ${destination} is not inside assets/`);
  mkdirSync(wanted, {recursive: true});
  const dest = realpathSync(wanted);
  if (dest !== assets && !inside(assets, dest)) fail('DESTINATION_OUTSIDE', `Destination ${destination} resolves outside assets/`);

  // The provider writes into a private staging folder, so it cannot overwrite an existing asset; accepted files are moved into place.
  const stage = realpathSync(mkdtempSync(path.join(dest, '.stage-')));
  const recordFile = path.join(assets, 'provenance.json');
  const before = existsSync(recordFile) ? readFileSync(recordFile, 'utf8') : null;
  const written = [];
  const rollback = () => {
    for (const f of written) rmSync(f, {force: true});
    if (before === null) rmSync(recordFile, {force: true}); else writeFileSync(recordFile, before);
  };
  try {
    // The provider sees only what it needs: its settings and where to write.
    const result = await provider.run({name: request.name, prompt: request.prompt, settings: structuredClone(request.settings ?? {}), destination: stage});
    if (!Array.isArray(result?.files) || !result.files.length) fail('OUTPUT_INVALID', `Provider ${id} returned no files`);
    const prov = result.provenance ?? {};
    for (const key of ['title', 'author', 'source', 'license']) if (!prov[key]) fail('PROVENANCE_MISSING', `Provider ${id} provenance needs ${key}`);
    if (!ORIGINS.includes(prov.origin)) fail('PROVENANCE_MISSING', `Provider ${id} provenance origin must be ${ORIGINS.join(', ')}`);

    const records = before ? JSON.parse(before) : {};
    records.files ??= {};
    const layers = [];
    const out = [];
    for (const f of result.files) {
      const file = path.resolve(stage, f.path ?? '');
      if (!f.path || !existsSync(file)) fail('OUTPUT_MISSING', `Provider ${id} listed ${f.path} but it does not exist`);
      if (lstatSync(file).isSymbolicLink()) fail('OUTPUT_OUTSIDE', `${f.path} is a link; links are not accepted`);
      const staged = realpathSync(file);
      if (!inside(stage, staged)) fail('OUTPUT_OUTSIDE', `${f.path} is outside the asset destination`);
      const stat = statSync(staged);
      if (!stat.isFile()) fail('OUTPUT_INVALID', `${f.path} is not a regular file`);
      if (stat.size > MAX_BYTES || stat.size === 0) fail('OUTPUT_TOO_LARGE', `${f.path} must be between 1 byte and ${MAX_BYTES} bytes`);
      const type = MEDIA_TYPES[path.extname(staged).toLowerCase()];
      if (!type || (f.mediaType && f.mediaType !== type)) fail('OUTPUT_TYPE', `${f.path}: type ${f.mediaType ?? path.extname(staged)} is not allowed (${Object.values(MEDIA_TYPES).join(', ')})`);
      const size = type === 'image/png' && !(f.width && f.height) ? pngSize(staged) : {width: f.width, height: f.height};
      if (!(size?.width > 0 && size?.height > 0)) fail('OUTPUT_INVALID', `${f.path}: width and height are needed`);
      const real = path.join(dest, path.relative(stage, staged));
      if (existsSync(real)) fail('OUTPUT_EXISTS', `${path.relative(root, real)} already exists; choose another name`);
      mkdirSync(path.dirname(real), {recursive: true});
      renameSync(staged, real);
      written.push(real);
      const local = path.relative(root, real).split(path.sep).join('/');
      records.files[local] = {...prov, provider: id};
      layers.push({file: `episodes/${episode}/${local}`, width: size.width, height: size.height, kind: type.startsWith('video') ? 'video' : 'image'});
      out.push({path: local, mediaType: type, ...size, bytes: stat.size, sha256: sha256(real)});
    }
    writeFileSync(`${recordFile}.tmp`, JSON.stringify(records, null, 2) + '\n');
    renameSync(`${recordFile}.tmp`, recordFile);
    // The same checks a supplied picture gets.
    const problems = mediaProblems({episode, scenes: [{id: 'provider', template: 'story', props: {beats: [{view: 'media', layers}]}}]}, episodeDir);
    if (problems.length) fail('VALIDATION_FAILED', problems.join('\n'));
    return {provider: id, files: out, provenance: {...prov, provider: id}};
  } catch (error) {
    rollback();
    // Whatever an adapter throws is reported with credentials hidden.
    throw error instanceof ProviderError ? error : new ProviderError('PROVIDER_FAILED', redact(error?.message ?? error));
  } finally {
    rmSync(stage, {recursive: true, force: true});
  }
};

// A provider that makes a synthetic gradient picture from the request, with no model, network or credentials.
// What it PROVES: registration, request handling, path confinement, size/type checks, provenance recording and the media checks all work.
// What it does NOT prove: that any real model works, that a licence is correct, picture quality, speed, or credential handling.
export const fixtureImageProvider = {
  kind: 'image', id: 'fixture-image', capabilities: {synthetic: true},
  run: ({name, prompt = '', settings, destination}) => {
    const {width = 64, height = 36} = settings;
    const seed = [...prompt].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
    const data = png(width, height, (x, y) => [(seed + x * 4) & 255, (seed >> 8) + y * 5 & 255, (seed >> 16) + (x + y) * 2 & 255]);
    writeFileSync(path.join(destination, `${name}.png`), data);
    return {
      files: [{path: `${name}.png`, mediaType: 'image/png'}],
      provenance: {title: `Synthetic gradient ${name}`, author: 'DrishyaForge fixture provider', source: 'generated locally from the request, no model', license: 'CC0-1.0', origin: 'generated'},
    };
  },
};
registerProvider(fixtureImageProvider);
