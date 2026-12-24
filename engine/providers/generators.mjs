// Music, sound effect, picture and video generation. Nothing is configured by default and no model is chosen
// for the person. Request shapes checked against the providers' API references on 2026-12-23. Never sent.
import {EngineError} from '../schema.mjs';
import {comfyui} from './comfyui.mjs';
import {sniff} from './files.mjs';
import {baseUrl, isLoopback, request, requestJson} from './http.mjs';

const OPENROUTER = 'https://openrouter.ai/api/v1';
const ELEVENLABS = 'https://api.elevenlabs.io/v1';
const price = (value) => (value !== undefined && value !== '' && Number(value) >= 0 ? Number(value) : undefined);
const times = (rate, n) => (rate === undefined ? NaN : rate * n);
const MB = 1024 ** 2;
const ASPECTS = {landscape: '16:9', portrait: '4:5', vertical: '9:16', square: '1:1'};
const SIZES = {landscape: '1536x1024', portrait: '1024x1536', vertical: '1024x1536', square: '1024x1024'};

const elevenAudio = async (url, json, {key, signal, fetch, sleep, timeoutMs}) => {
  const {data} = await request(url, {method: 'POST', json, signal, fetch, sleep, timeoutMs, maxBytes: 64 * MB, accept: ['audio/', 'application/octet-stream'], headers: {'xi-api-key': key}});
  return {data, extension: sniff(data, ['.mp3'])};
};

const music = (env, deps) => {
  const key = env.ELEVENLABS_API_KEY;
  if (!key) return null;
  const model = env.DRISHYAFORGE_ELEVENLABS_MUSIC_MODEL || undefined;
  return {
    id: 'elevenlabs', kind: 'music', remote: true, model, seconds: {min: 3, max: 600, default: 30}, type: 'audio', maxBytes: 64 * MB,
    terms: {env: 'DRISHYAFORGE_ELEVENLABS_TERMS', url: 'https://elevenlabs.io/terms-of-use'},
    cost: ({seconds}) => times(price(env.DRISHYAFORGE_ELEVENLABS_MUSIC_USD_PER_MINUTE), seconds / 60),
    run: ({prompt, seconds, instrumental = true}, signal) => elevenAudio(`${ELEVENLABS}/music?output_format=mp3_44100_128`,
      {prompt, music_length_ms: Math.round(seconds * 1000), force_instrumental: instrumental, ...(model ? {model_id: model} : {})}, {key, signal, ...deps}),
  };
};

const sfx = (env, deps) => {
  const key = env.ELEVENLABS_API_KEY;
  if (!key) return null;
  return {
    id: 'elevenlabs', kind: 'sfx', remote: true, seconds: {min: 0.5, max: 30, default: 3}, type: 'audio', maxBytes: 64 * MB,
    terms: {env: 'DRISHYAFORGE_ELEVENLABS_TERMS', url: 'https://elevenlabs.io/terms-of-use'},
    cost: () => times(price(env.DRISHYAFORGE_ELEVENLABS_SFX_USD_PER_REQUEST), 1),
    run: ({prompt, seconds, loop = false}, signal) => elevenAudio(`${ELEVENLABS}/sound-generation?output_format=mp3_44100_128`,
      {text: prompt, duration_seconds: seconds, loop}, {key, signal, ...deps}),
  };
};

/** POST {base}/images/generations: OpenAI, OpenRouter's Image API and compatible local servers. */
const image = (env, deps) => {
  const model = env.DRISHYAFORGE_IMAGE_MODEL, configured = env.DRISHYAFORGE_IMAGE_BASE_URL;
  if (!model || !configured) return null;
  const base = baseUrl(configured), host = new URL(base).hostname, local = isLoopback(base);
  const key = env.DRISHYAFORGE_IMAGE_API_KEY || (host === 'openrouter.ai' ? env.OPENROUTER_API_KEY : host === 'api.openai.com' ? env.OPENAI_API_KEY : undefined);
  if (!key && !local) return null;
  const openrouter = host.endsWith('openrouter.ai');
  return {
    id: openrouter ? 'openrouter' : local ? 'local' : 'openai-compatible', kind: 'image', remote: !local, model, type: 'image', maxBytes: 48 * MB,
    terms: {env: 'DRISHYAFORGE_IMAGE_TERMS', url: openrouter ? 'https://openrouter.ai/terms' : host === 'api.openai.com' ? 'https://openai.com/policies/terms-of-use/' : base},
    cost: () => (local ? 0 : times(price(env.DRISHYAFORGE_IMAGE_USD_PER_IMAGE), 1)),
    async run({prompt, aspect = 'landscape'}, signal) {
      const {body} = await requestJson(`${base}/images/generations`, {
        method: 'POST', signal, ...deps, maxBytes: 48 * MB, headers: key ? {authorization: `Bearer ${key}`} : {},
        json: {model, prompt, n: 1, ...(openrouter ? {aspect_ratio: ASPECTS[aspect]} : {size: SIZES[aspect]})},
      });
      const encoded = body.data?.[0]?.b64_json;
      if (typeof encoded !== 'string') throw Object.assign(new EngineError('PROVIDER_FAILED', 'the image service returned no image data'), {billable: true});
      const data = Buffer.from(encoded, 'base64');
      return {data, extension: sniff(data, ['.png', '.jpg', '.webp']), costUsd: body.usage?.cost};
    },
  };
};

export const VIDEO_STATES = ['pending', 'in_progress', 'completed', 'failed', 'cancelled', 'expired'];

/** OpenRouter's asynchronous video API: submit, poll, then fetch the finished file with the same key. */
const openrouterVideo = (env, deps) => {
  const model = env.DRISHYAFORGE_VIDEO_MODEL;
  const base = baseUrl(env.DRISHYAFORGE_VIDEO_BASE_URL || OPENROUTER);
  const key = env.DRISHYAFORGE_VIDEO_API_KEY || (new URL(base).hostname === 'openrouter.ai' ? env.OPENROUTER_API_KEY : undefined);
  if (!model || !key) return null;
  const auth = {authorization: `Bearer ${key}`};
  const sameOrigin = (value) => { try { return new URL(value, base).origin === new URL(base).origin; } catch { return false; } };
  return {
    id: 'openrouter', kind: 'video', remote: !isLoopback(base), model, async: true, seconds: {min: 1, max: 30, default: 5}, type: 'video', maxBytes: 512 * MB,
    // Whether the chosen model takes a first frame depends on the model; the service refuses one that does not.
    inputs: ['text', 'image'], license: env.DRISHYAFORGE_VIDEO_LICENSE || 'the terms of the chosen model and of OpenRouter',
    terms: {env: 'DRISHYAFORGE_VIDEO_TERMS', url: 'https://openrouter.ai/terms'},
    cost: ({seconds}) => times(price(env.DRISHYAFORGE_VIDEO_USD_PER_SECOND), seconds),
    async submit({prompt, seconds, aspect = 'landscape', image}, signal) {
      const first = image ? {frame_images: [{type: 'image_url', frame_type: 'first_frame',
        image_url: {url: `data:image/${image.extension === '.jpg' ? 'jpeg' : image.extension.slice(1)};base64,${image.data.toString('base64')}`}}]} : {};
      const {body} = await requestJson(`${base}/videos`, {method: 'POST', signal, ...deps, headers: auth, json: {model, prompt, duration: Math.round(seconds), aspect_ratio: ASPECTS[aspect], ...first}});
      if (!/^[\w.:-]{1,200}$/.test(body.id ?? '')) throw Object.assign(new EngineError('PROVIDER_FAILED', 'the video service returned no job id'), {billable: true});
      return {remoteId: body.id};
    },
    async status(remoteId, signal) {
      const {body} = await requestJson(`${base}/videos/${encodeURIComponent(remoteId)}`, {signal, ...deps, headers: auth});
      if (!VIDEO_STATES.includes(body.status)) throw new EngineError('PROVIDER_FAILED', 'the video service reported an unknown state');
      const content = body.unsigned_urls?.[0];
      return {state: body.status, costUsd: body.usage?.cost, contentUrl: content && sameOrigin(content) ? new URL(content, base).href : undefined};
    },
    async download(contentUrl, signal) {
      if (!sameOrigin(contentUrl)) throw new EngineError('PROVIDER_FAILED', 'the finished video is on an unexpected host');
      const {data} = await request(contentUrl, {signal, ...deps, headers: auth, maxBytes: 512 * MB, accept: ['video/mp4', 'application/octet-stream']});
      return {data, extension: sniff(data, ['.mp4'])};
    },
  };
};

// The video adapter contract. Every adapter answers:
//   {id, kind: 'video', model, remote, async: true, inputs: ['text', 'image'], seconds: {min, max, default}, maxBytes,
//    license, terms: {env, url}, cost(params) -> usd (NaN: unknown, so it is refused),
//    submit(params, signal) -> {remoteId}, status(remoteId, signal) -> {state: VIDEO_STATES, contentUrl?, costUsd?, message?},
//    download(contentUrl, signal) -> {data (MP4), extension}, cancel?(remoteId, signal) -> {cancelled}}
// Adapters without `cancel` cannot be stopped from here; OpenRouter documents no cancel request.
const VIDEO = new Map([['comfyui', comfyui], ['openrouter', openrouterVideo]]);

/** For an embedding application: add another video service. `make(env, deps)` answers an adapter or null. */
export const registerVideoProvider = (id, make) => {
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(id) || typeof make !== 'function') throw new EngineError('BAD_REQUEST', 'give an id and a function');
  VIDEO.set(id, make);
};
export const videoProviderIds = () => [...VIDEO.keys()];

export const checkVideoAdapter = (a) => {
  const missing = ['id', 'model', 'seconds', 'terms', 'license', 'inputs', 'maxBytes'].filter((k) => !a[k])
    .concat(['cost', 'submit', 'status', 'download'].filter((k) => typeof a[k] !== 'function'));
  if (a.kind !== 'video' || a.async !== true || missing.length) throw new EngineError('PROVIDER_CONFIG', `the video adapter does not meet the contract: ${missing.join(', ') || 'kind and async'}`);
  return a;
};

/**
 * One provider only, never a fallback: the one asked for, else DRISHYAFORGE_VIDEO_PROVIDER, else the person's own
 * ComfyUI when its address is set, else the hosted service.
 */
const video = (env, deps, provider) => {
  const id = provider || env.DRISHYAFORGE_VIDEO_PROVIDER || (env.DRISHYAFORGE_COMFYUI_URL ? 'comfyui' : 'openrouter');
  const made = VIDEO.get(id)?.(env, deps);
  return made ? checkVideoAdapter(made) : null;
};

const MAKERS = {music, sfx, image, video};
export const GENERATOR_KINDS = Object.keys(MAKERS);
export const generatorFromEnv = (kind, env = {}, deps = {}, provider) => MAKERS[kind]?.(env, deps, provider) ?? null;
