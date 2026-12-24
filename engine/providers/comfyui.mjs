// Video from a ComfyUI server the person runs (this computer, their own machine or a cloud notebook). The request
// is their exported "API format" workflow with placeholders, so any model ComfyUI can run works and none is chosen
// for them. Routes and history shapes were read from ComfyUI's server.py, execution.py and nodes on 2026-12-24.
// No server has been contacted: runtime behaviour is unverified.
//
// Placeholders: {{prompt}} {{negative}} {{seed}} {{width}} {{height}} {{frames}} {{fps}} {{image}}. A value that is
// only a placeholder keeps its type (a number stays a number); values are placed into parsed JSON, so a prompt
// cannot change the workflow's structure.
import {createHash, randomInt} from 'node:crypto';
import {existsSync, readFileSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {EngineError} from '../schema.mjs';
import {sniff} from './files.mjs';
import {baseUrl, isLoopback, request, requestJson} from './http.mjs';

const MB = 1024 ** 2;
const PRESETS_DIR = fileURLToPath(new URL('../../config/comfyui/', import.meta.url));
/** Workflows shipped with the engine, written from the official ComfyUI templates. None has been run. */
export const COMFY_PRESETS = {
  'wan22-ti2v-5b': {model: 'Wan2.2-TI2V-5B', license: 'Apache-2.0', licenseUrl: 'https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B',
    text: 'wan22-ti2v-5b.t2v.json', image: 'wan22-ti2v-5b.i2v.json', fps: 24, frameStep: 4},
};
// Multiples of 32, which the current latent video models require.
const SIZES = {landscape: [1280, 704], portrait: [768, 960], vertical: [704, 1280], square: [960, 960]};
const bad = (message) => new EngineError('PROVIDER_CONFIG', message);

const loadWorkflow = (file) => {
  if (!existsSync(file) || statSync(file).size > MB) throw bad('the ComfyUI workflow file is missing or too large');
  let graph;
  try { graph = JSON.parse(readFileSync(file, 'utf8')); } catch { throw bad('the ComfyUI workflow is not JSON'); }
  const nodes = graph && typeof graph === 'object' && !Array.isArray(graph) ? Object.values(graph) : [];
  if (!nodes.length || !nodes.every((n) => typeof n?.class_type === 'string' && n.inputs && typeof n.inputs === 'object')) {
    throw bad('the ComfyUI workflow must be in API format (in ComfyUI: Workflow, then Export (API))');
  }
  return graph;
};

export const fillWorkflow = (graph, values) => {
  const fill = (v) => {
    if (typeof v === 'string') {
      const whole = /^\{\{(\w+)\}\}$/.exec(v);
      if (whole && Object.hasOwn(values, whole[1])) return values[whole[1]];
      return v.replace(/\{\{(\w+)\}\}/g, (all, name) => (Object.hasOwn(values, name) ? String(values[name]) : all));
    }
    if (Array.isArray(v)) return v.map(fill);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]));
    return v;
  };
  return fill(graph);
};

const uses = (graph, name) => JSON.stringify(graph).includes(`{{${name}}}`);

export const comfyui = (env = {}, deps = {}) => {
  const address = env.DRISHYAFORGE_COMFYUI_URL;
  const chosen = env.DRISHYAFORGE_COMFYUI_WORKFLOW;
  const imageFile = env.DRISHYAFORGE_COMFYUI_I2V_WORKFLOW;
  if (!address || !(chosen || imageFile)) return null;
  const preset = Object.hasOwn(COMFY_PRESETS, chosen ?? '') ? COMFY_PRESETS[chosen] : undefined;
  const files = {
    text: preset ? path.join(PRESETS_DIR, preset.text) : chosen,
    image: imageFile || (preset ? path.join(PRESETS_DIR, preset.image) : undefined),
  };
  const base = baseUrl(address);
  const local = isLoopback(base);
  const key = env.DRISHYAFORGE_COMFYUI_API_KEY;
  const auth = key ? {authorization: `Bearer ${key}`} : {};
  const number = (value, fallback, min, max) => (Number(value) >= min && Number(value) <= max ? Number(value) : fallback);
  const fps = number(env.DRISHYAFORGE_COMFYUI_FPS, preset?.fps ?? 24, 1, 60);
  const step = number(env.DRISHYAFORGE_COMFYUI_FRAME_STEP, preset?.frameStep ?? 4, 1, 16);
  const price = env.DRISHYAFORGE_VIDEO_USD_PER_SECOND;
  const rate = price !== undefined && price !== '' && Number(price) >= 0 ? Number(price) : undefined;
  const call = (route, options = {}) => requestJson(`${base}${route}`, {...options, ...deps, headers: auth});
  // Cancelling answers with an empty body.
  const tell = (route, json, signal) => request(`${base}${route}`, {method: 'POST', json, signal, ...deps, headers: auth,
    accept: ['', 'application/json', 'application/octet-stream', 'text/plain']});
  const queued = async (remoteId, signal) => {
    const {body} = await call('/queue', {signal});
    const has = (list) => (list ?? []).some((entry) => entry?.[1] === remoteId);
    return has(body.queue_running) ? 'in_progress' : has(body.queue_pending) ? 'pending' : null;
  };
  const history = async (remoteId, signal) => (await call(`/history/${encodeURIComponent(remoteId)}`, {signal, maxBytes: 8 * MB})).body?.[remoteId];
  const view = (file) => `${base}/view?${new URLSearchParams({filename: file.filename, subfolder: file.subfolder ?? '', type: file.type ?? 'output'})}`;

  return {
    id: 'comfyui', kind: 'video', remote: !local, model: env.DRISHYAFORGE_VIDEO_MODEL || preset?.model || 'comfyui-workflow', async: true,
    seconds: {min: 1, max: 10, default: 5}, type: 'video', maxBytes: 512 * MB,
    inputs: [...(files.text ? ['text'] : []), ...(files.image ? ['image'] : [])],
    // A local video model can take far longer than a hosted service.
    maxJobMs: 6 * 3600 * 1000, maxPolls: 2000,
    license: env.DRISHYAFORGE_VIDEO_LICENSE || preset?.license || 'not stated: check the licence of the model your workflow loads',
    terms: {env: 'DRISHYAFORGE_VIDEO_TERMS', url: preset?.licenseUrl ?? base},
    // Own hardware costs nothing per request; another machine needs its price stated, "0" included.
    cost: ({seconds}) => (local && rate === undefined ? 0 : rate === undefined ? NaN : rate * seconds),

    async submit({prompt, seconds, aspect = 'landscape', image, seed = randomInt(0, 2 ** 31)}, signal) {
      const file = image ? files.image : files.text;
      if (!file) throw bad(image ? 'no image-to-video workflow is configured (DRISHYAFORGE_COMFYUI_I2V_WORKFLOW)' : 'no text-to-video workflow is configured (DRISHYAFORGE_COMFYUI_WORKFLOW)');
      const graph = loadWorkflow(file);
      if (!uses(graph, 'prompt')) throw bad('the ComfyUI workflow has no {{prompt}} placeholder');
      if (image && !uses(graph, 'image')) throw bad('the image-to-video workflow has no {{image}} placeholder, so the picture would be ignored');
      const [width, height] = SIZES[aspect] ?? SIZES.landscape;
      const values = {prompt, negative: env.DRISHYAFORGE_COMFYUI_NEGATIVE ?? 'text, watermark, distorted, blurry, static image', seed, width, height, fps,
        frames: Math.max(1, Math.round((seconds * fps) / step)) * step + 1};
      if (image) {
        const name = `df-${createHash('sha256').update(image.data).digest('hex').slice(0, 24)}${image.extension}`;
        const form = new FormData();
        form.append('image', new Blob([image.data]), name);
        form.append('overwrite', 'true');
        const {body} = await call('/upload/image', {method: 'POST', body: form, signal});
        if (typeof body.name !== 'string' || !body.name) throw new EngineError('PROVIDER_FAILED', 'ComfyUI did not accept the picture');
        values.image = body.subfolder ? `${body.subfolder}/${body.name}` : body.name;
      }
      const {body} = await call('/prompt', {method: 'POST', json: {prompt: fillWorkflow(graph, values), client_id: 'drishyaforge'}, signal});
      if (!/^[\w-]{1,100}$/.test(body.prompt_id ?? '')) throw Object.assign(new EngineError('PROVIDER_FAILED', 'ComfyUI returned no prompt id'), {billable: true});
      return {remoteId: body.prompt_id};
    },

    async status(remoteId, signal) {
      let entry = await history(remoteId, signal);
      if (!entry) {
        const waiting = await queued(remoteId, signal);
        if (waiting) return {state: waiting};
        // It may have finished between the two looks; otherwise the server no longer knows it (restarted).
        entry = await history(remoteId, signal);
        if (!entry) return {state: 'expired'};
      }
      if (entry.status?.status_str === 'error') return {state: 'failed'};
      const made = Object.values(entry.outputs ?? {}).flatMap((o) => Object.values(o).filter(Array.isArray).flat())
        .find((f) => typeof f?.filename === 'string' && f.filename.toLowerCase().endsWith('.mp4'));
      // A workflow that saved no MP4 has produced nothing usable; a still or another format is never taken instead.
      if (!made) return {state: 'failed', message: 'the workflow saved no MP4; end it with SaveVideo writing MP4'};
      return {state: 'completed', contentUrl: view(made)};
    },

    async download(contentUrl, signal) {
      if (!contentUrl.startsWith(`${base}/view?`)) throw new EngineError('PROVIDER_FAILED', 'the finished video is at an unexpected address');
      const {data} = await request(contentUrl, {signal, ...deps, headers: auth, maxBytes: 512 * MB, accept: ['video/', 'application/octet-stream']});
      return {data, extension: sniff(data, ['.mp4'])};
    },

    async cancel(remoteId, signal) {
      // A finished job is not thrown away: its file is there to be fetched.
      if (await history(remoteId, signal)) return {cancelled: false};
      await tell('/queue', {delete: [remoteId]}, signal);
      // Older servers interrupt whatever is running, so only a job seen running is interrupted.
      if (await queued(remoteId, signal) === 'in_progress') await tell('/interrupt', {prompt_id: remoteId}, signal);
      return {cancelled: true};
    },
  };
};
