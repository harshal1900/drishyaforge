// Voice models a person can choose to install. addons/voices/models.json lists each with its licence, size and
// pinned files; nothing is downloaded unless the person runs the installer and accepts the licence, and a file
// is kept only if it is exactly the listed bytes.
import {createHash, randomBytes} from 'node:crypto';
import {createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync} from 'node:fs';
import {open} from 'node:fs/promises';
import path from 'node:path';
import {root, voiceModelDir} from '../../scripts/lib/workspace.mjs';
import {addonDir} from '../addons.mjs';
import {EngineError} from '../schema.mjs';

export const voiceCatalogue = (engine = root) => JSON.parse(readFileSync(path.join(engine, 'addons/voices/models.json'), 'utf8'));
const find = (id, engine) => {
  const pack = voiceCatalogue(engine).packs.find((p) => p.id === id);
  if (!pack) throw new EngineError('NOT_FOUND', `no voice pack "${id}"; see the list`);
  return pack;
};

/** Where a pack's files go: the local voice keeps its models where it already looks for them. */
export const packDir = (pack, env = process.env) => (pack.engine === 'kokoro' ? voiceModelDir(env) : path.join(addonDir('voices', env), pack.id));

const sized = (file, bytes) => existsSync(file) && statSync(file).size === bytes;

/** 'installed' when every file is there at its listed size, 'incomplete' when some are, else 'absent'. */
export const packState = (pack, env = process.env) => {
  const dir = packDir(pack, env);
  const found = pack.files.filter((f) => sized(path.join(dir, f.path), f.bytes)).length;
  return found === pack.files.length ? 'installed' : found ? 'incomplete' : 'absent';
};

const hashFile = (file) => new Promise((resolve, reject) => {
  const hash = createHash('sha256');
  createReadStream(file).on('data', (d) => hash.update(d)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
});

/** Reads every installed byte again. Returns the paths that are missing or differ. */
export const verifyPack = async (id, {env = process.env, engine} = {}) => {
  const pack = find(id, engine), dir = packDir(pack, env);
  const bad = [];
  for (const f of pack.files) {
    const file = path.join(dir, f.path);
    if (!sized(file, f.bytes) || await hashFile(file) !== f.sha256) bad.push(f.path);
  }
  return {id, ok: !bad.length, bad};
};

const download = async (wanted, to, {fetch, signal}) => {
  const response = await fetch(wanted.url, {signal, redirect: 'follow'});
  if (!response.ok) throw new EngineError('DOWNLOAD_FAILED', `${wanted.path}: the server answered ${response.status}`);
  const partial = `${to}.${randomBytes(4).toString('hex')}.partial`;
  const hash = createHash('sha256');
  let bytes = 0;
  const out = await open(partial, 'w');
  try {
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > wanted.bytes) break;
      hash.update(chunk);
      await out.write(chunk);
    }
    await out.close();
    if (bytes !== wanted.bytes || hash.digest('hex') !== wanted.sha256) {
      throw new EngineError('CHECKSUM_FAILED', `${wanted.path} is not the listed file (size or SHA-256 differs); nothing was kept`);
    }
    renameSync(partial, to);
  } finally {
    await out.close().catch(() => {});
    rmSync(partial, {force: true});
  }
};

/** `accept` must be true: the person has read the licence shown in the list. Files already right are not fetched again. */
export const installPack = async (id, {env = process.env, accept = false, fetch = globalThis.fetch, signal, onFile, engine} = {}) => {
  const pack = find(id, engine);
  if (!accept) throw new EngineError('CONSENT_REQUIRED', `installing "${id}" downloads ${Math.ceil(pack.files.reduce((n, f) => n + f.bytes, 0) / 1e6)} MB under this licence: ${pack.licence}. ${pack.credit} Run it again with --yes to accept`);
  const dir = packDir(pack, env);
  let fetched = 0;
  for (const wanted of pack.files) {
    const to = path.join(dir, wanted.path);
    if (sized(to, wanted.bytes) && await hashFile(to) === wanted.sha256) continue;
    mkdirSync(path.dirname(to), {recursive: true});
    onFile?.(wanted);
    await download(wanted, to, {fetch, signal});
    fetched++;
  }
  return {id, dir, fetched, state: packState(pack, env)};
};

/**
 * The installed Piper packs as {language: {model, pack}}: the first listed per language, or the ones named in
 * DRISHYAFORGE_PIPER_PACKS (comma separated, first wins).
 */
export const installedPiperVoices = (env = process.env) => {
  const chosen = String(env.DRISHYAFORGE_PIPER_PACKS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const packs = voiceCatalogue().packs.filter((p) => p.engine === 'piper');
  const ordered = chosen.length ? chosen.flatMap((id) => packs.filter((p) => p.id === id)) : packs;
  const voices = {};
  for (const pack of ordered) {
    if (!voices[pack.language] && packState(pack, env) === 'installed') voices[pack.language] = {model: path.join(packDir(pack, env), pack.model), pack};
  }
  return voices;
};
