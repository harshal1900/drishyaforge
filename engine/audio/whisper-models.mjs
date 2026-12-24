// Small multilingual whisper.cpp models, downloaded only when a person asks for one by name. Each is pinned to one
// revision of https://huggingface.co/ggerganov/whisper.cpp (MIT, as are OpenAI's Whisper models) and kept only if its
// size and SHA-256 match what is written here.
import {createHash, randomBytes} from 'node:crypto';
import {createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync} from 'node:fs';
import path from 'node:path';
import {pipeline} from 'node:stream/promises';
import {Readable, Transform} from 'node:stream';
import {workspaceDir} from '../../scripts/lib/workspace.mjs';
import {EngineError} from '../schema.mjs';

const REVISION = '5359861c739e955e79d9a303bcbc70fb988958b1';
export const WHISPER_MODELS = {
  tiny: {bytes: 77_691_713, sha256: 'be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21'},
  base: {bytes: 147_951_465, sha256: '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe'},
  small: {bytes: 487_601_967, sha256: '1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b'},
  'tiny.en': {bytes: 77_704_715, sha256: '921e4cf8686fdd993dcd081a5da5b6c365bfde1162e72b08d75ac75289920b1f'},
  'base.en': {bytes: 147_964_211, sha256: 'a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002'},
  'small.en': {bytes: 487_614_201, sha256: 'c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d'},
};

export const whisperModelDir = (env = process.env) => path.join(env.DRISHYAFORGE_MODELS ? path.resolve(env.DRISHYAFORGE_MODELS) : path.join(workspaceDir(env), 'models'), 'whisper');

const known = (name) => {
  if (!Object.hasOwn(WHISPER_MODELS, name)) throw new EngineError('BAD_REQUEST', `choose a model: ${Object.keys(WHISPER_MODELS).join(', ')}`);
  return WHISPER_MODELS[name];
};

/** DRISHYAFORGE_WHISPER_MODEL is a file, or the name of a model downloaded here. */
export const whisperModelPath = (value, env = process.env) => (Object.hasOwn(WHISPER_MODELS, value ?? '') ? path.join(whisperModelDir(env), `ggml-${value}.bin`) : value);

export const listWhisperModels = (env = process.env) => Object.entries(WHISPER_MODELS).map(([name, m]) => ({name, megabytes: Math.round(m.bytes / 1e6), downloaded: existsSync(whisperModelPath(name, env))}));

const matches = async (file, {bytes, sha256}) => {
  if (statSync(file).size !== bytes) return false;
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex') === sha256;
};

/** `model` replaces the pinned entry in tests. Nothing is downloaded when a verified copy is already there. */
export const downloadWhisperModel = async (name, {env = process.env, fetch = globalThis.fetch, model, signal} = {}) => {
  const pinned = model ?? known(name);
  known(name);
  const file = whisperModelPath(name, env);
  const use = `set DRISHYAFORGE_WHISPER_MODEL=${name}`;
  if (existsSync(file) && await matches(file, pinned)) return {name, file, downloaded: false, next: use};
  const response = await fetch(`https://huggingface.co/ggerganov/whisper.cpp/resolve/${REVISION}/ggml-${name}.bin`, {signal});
  if (!response.ok || !response.body) throw new EngineError('DOWNLOAD_FAILED', `the model could not be downloaded (HTTP ${response.status})`);
  mkdirSync(path.dirname(file), {recursive: true});
  // Its own name: two downloads writing one file could keep bytes that neither of them checked.
  const partial = `${file}.${randomBytes(4).toString('hex')}.partial`;
  const hash = createHash('sha256');
  let bytes = 0;
  const check = new Transform({transform(chunk, _, next) {
    bytes += chunk.length;
    if (bytes > pinned.bytes) return next(new EngineError('DOWNLOAD_FAILED', 'the download is larger than the model'));
    hash.update(chunk);
    return next(null, chunk);
  }});
  try {
    await pipeline(Readable.fromWeb(response.body), check, createWriteStream(partial), {signal});
    if (bytes !== pinned.bytes || hash.digest('hex') !== pinned.sha256) throw new EngineError('DOWNLOAD_FAILED', 'the download does not match its checksum and was removed');
    renameSync(partial, file);
  } finally {
    rmSync(partial, {force: true});
  }
  return {name, file, downloaded: true, next: use};
};
