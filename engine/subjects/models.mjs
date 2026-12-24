// The optional subject detector: a WebAssembly ONNX runtime (addons/subject-detection) and three small models, kept in
// the workspace. A model is fetched only when the person asks, and its size and SHA-256 are checked when it is fetched
// and again every time it is loaded. Detection itself sends nothing anywhere.
import {spawn} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {addonDir, addonManifest, resolveAddon} from '../addons.mjs';
import {EngineError} from '../schema.mjs';

export const ADDON = 'subject-detection';

export const MODELS = {
  faces: {
    file: 'face_detection_yunet_2023mar.onnx', bytes: 232589, sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4',
    url: 'https://media.githubusercontent.com/media/opencv/opencv_zoo/f12e12798e8314f7c074a6656816c048dcc95b7a/models/face_detection_yunet/face_detection_yunet_2023mar.onnx',
    licence: 'MIT', source: 'YuNet, OpenCV Zoo (github.com/opencv/opencv_zoo)',
  },
  objects: {
    file: 'yolox_nano.onnx', bytes: 3659407, sha256: 'c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d',
    url: 'https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_nano.onnx',
    licence: 'Apache-2.0', source: 'YOLOX-Nano 0.1.1rc0, Megvii (github.com/Megvii-BaseDetection/YOLOX)',
  },
  salient: {
    file: 'u2netp.onnx', bytes: 4574861, sha256: '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',
    url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx',
    licence: 'Apache-2.0', source: 'U^2-Net-p, Qin et al. (github.com/xuebinqin/U-2-Net), ONNX export published by rembg',
  },
};

export const modelDir = (env = process.env) => path.join(addonDir(ADDON, env), 'models');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const REMEDY = 'a person installs it with: df detector install';

/** What is in place, without loading anything. */
export const detectorStatus = (env = process.env) => {
  const runtime = !!resolveAddon(ADDON, 'onnxruntime-web', env);
  const models = Object.fromEntries(Object.entries(MODELS).map(([name, m]) => {
    const found = statSync(path.join(modelDir(env), m.file), {throwIfNoEntry: false});
    return [name, {installed: found?.size === m.bytes, file: m.file, bytes: m.bytes, sha256: m.sha256, licence: m.licence, source: m.source}];
  }));
  const ready = runtime && Object.values(models).every((m) => m.installed);
  return {ready, runtime, models, ...(ready ? {} : {remedy: REMEDY})};
};

const unavailable = (message) => new EngineError('NOT_AVAILABLE', `${message}; ${REMEDY}`);

/** A model's bytes, refused unless they are exactly the ones recorded above. */
export const readModel = (name, env = process.env, models = MODELS) => {
  const model = models[name];
  const file = path.join(modelDir(env), model.file);
  if (!existsSync(file)) throw unavailable(`the ${name} model is not installed`);
  const bytes = readFileSync(file);
  if (bytes.length !== model.bytes || sha256(bytes) !== model.sha256) throw unavailable(`the ${name} model file is not the recorded one`);
  return bytes;
};

export const loadRuntime = async (env = process.env) => {
  const entry = resolveAddon(ADDON, 'onnxruntime-web', env);
  if (!entry) throw unavailable('the local ONNX runtime is not installed');
  const module = await import(pathToFileURL(entry).href);
  const ort = module.InferenceSession ? module : module.default;
  ort.env.wasm.numThreads = 1;
  return ort;
};

/** Downloads the models that are not already in place. `get` is fetch. */
export const fetchModels = async ({env = process.env, get = fetch, models = MODELS, signal} = {}) => {
  const dir = modelDir(env);
  mkdirSync(dir, {recursive: true});
  const fetched = [];
  for (const [name, model] of Object.entries(models)) {
    const file = path.join(dir, model.file);
    if (existsSync(file) && sha256(readFileSync(file)) === model.sha256) continue;
    const response = await get(model.url, {signal});
    if (!response.ok) throw new EngineError('TOOL_FAILED', `the ${name} model could not be downloaded (HTTP ${response.status})`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length !== model.bytes || sha256(bytes) !== model.sha256) throw new EngineError('BAD_MEDIA', `the downloaded ${name} model does not match its recorded size and SHA-256, so it was not kept`);
    const partial = `${file}.${randomBytes(4).toString('hex')}.partial`;
    try {
      writeFileSync(partial, bytes);
      renameSync(partial, file);
    } finally {
      rmSync(partial, {force: true});
    }
    fetched.push(name);
  }
  return fetched;
};

const npmCi = (cwd) => new Promise((resolve, reject) => {
  // npm is a batch file on Windows, which only a shell can start; every argument here is fixed.
  const child = spawn('npm', ['ci', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund'], {cwd, stdio: 'inherit', shell: process.platform === 'win32'});
  child.on('error', reject);
  child.on('close', (code) => (code === 0 ? resolve() : reject(new EngineError('TOOL_FAILED', `npm ci failed in ${cwd} (${code})`))));
});

/** The runtime from its committed lockfile, then the models. Both stay in the workspace across upgrades. */
export const installDetector = async ({env = process.env, get, run = npmCi, models} = {}) => {
  const dir = addonDir(ADDON, env);
  mkdirSync(dir, {recursive: true});
  for (const name of ['package.json', 'package-lock.json']) copyFileSync(path.join(addonManifest(ADDON), name), path.join(dir, name));
  await run(dir);
  const fetched = await fetchModels({env, get, models});
  return {...detectorStatus(env), folder: dir, fetched};
};
