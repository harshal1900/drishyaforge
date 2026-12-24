// What each way of producing a voice can really do. A delivery it cannot perform is reported as unsupported,
// never imitated with volume or speed and relabelled.
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {root} from '../../scripts/lib/workspace.mjs';
import {addonVersion} from '../addons.mjs';
import {readWav} from '../providers/files.mjs';
import {VOICE_IDS, voiceFromEnv} from '../providers/voice.mjs';
import {builtInLanguages} from './language.mjs';
import {DELIVERIES, EngineError} from '../schema.mjs';

const ALTERNATIVES = ['record the line yourself and attach it as the narration take', 'enable a local expressive voice provider that lists this delivery'];
const deliveries = (supported, reason) => Object.fromEntries(DELIVERIES.map((d) => [d, supported.includes(d) ? {supported: true} : {supported: false, reason, alternatives: ALTERNATIVES}]));
const cloning = {supported: false, requires: 'recorded consent from the person whose voice it is'};

const providers = new Map();
const enabled = new Map();

/** {id, local: true, deliveries: [...], cloning?: boolean, synthesize(request) -> {file}}. Registered but off until a person enables it. */
export const registerExpressiveProvider = (provider) => {
  if (!/^[\w-]+$/.test(provider?.id ?? '') || ['kokoro', 'recorded', 'none', 'expressive', ...VOICE_IDS].includes(provider.id) || typeof provider.synthesize !== 'function'
    || !Array.isArray(provider.deliveries) || !provider.deliveries.every((d) => DELIVERIES.includes(d))) {
    throw new EngineError('BAD_REQUEST', 'an expressive voice provider needs an id, known deliveries and synthesize()');
  }
  if (provider.local !== true || provider.paid || provider.remote) throw new EngineError('PROVIDER_NOT_LOCAL', 'only local, free voice providers are accepted in this version');
  providers.set(provider.id, provider);
};
export const enableExpressiveProvider = (id, {by} = {}) => {
  if (!providers.has(id)) throw new EngineError('UNAVAILABLE', `no voice provider "${id}" is registered`);
  if (typeof by !== 'string' || !by.trim()) throw new EngineError('CONSENT_REQUIRED', 'say which person enables this provider');
  enabled.set(id, {by, at: new Date().toISOString()});
};
export const removeExpressiveProvider = (id) => { enabled.delete(id); providers.delete(id); };

export const kokoroInstalled = () => !!addonVersion('tts', 'kokoro-js');

export const voiceCapabilities = (backend = 'kokoro', {env = process.env} = {}) => {
  if (VOICE_IDS.includes(backend)) {
    const service = voiceFromEnv(backend, env);
    return {
      backend, available: !!service, ...(service ? {} : {reason: 'not configured; see docs/PROVIDERS.md'}), languages: service?.languages ?? 'depends on the configured model',
      controls: service ? {voice: true, speed: service.speed, pauses: true, pitch: false, ...service.controls} : {},
      deliveries: deliveries(service?.deliveries ?? [], 'the configured service and model have no documented control for it'), cloning,
    };
  }
  if (backend === 'kokoro') {
    return {
      backend, available: kokoroInstalled(), languages: builtInLanguages(env), defaultVoice: 'am_puck',
      controls: {voice: true, speed: {min: 0.5, max: 2}, pauses: true, emphasis: 'text only: rewrite wording or punctuation', intensity: false, pitch: false, prosody: false},
      deliveries: deliveries(['conversational'], 'Kokoro has no emotion or whisper control'), cloning,
    };
  }
  if (backend === 'recorded') {
    return {backend, available: true, languages: 'any', controls: {voice: false, speed: false, pauses: true, emphasis: 'performed', intensity: 'performed', pitch: 'performed', prosody: 'performed'}, deliveries: deliveries(DELIVERIES), cloning};
  }
  if (backend === 'none') return {backend, available: true, languages: 'any', controls: {voice: false, speed: false, pauses: true}, deliveries: deliveries([], 'captions only: there is no speech'), cloning};
  const id = backend === 'expressive' ? [...enabled.keys()][0] : backend;
  const provider = providers.get(id);
  if (backend !== 'expressive' && !provider) throw new EngineError('BAD_REQUEST', `unknown voice backend "${backend}"`);
  const on = !!provider && enabled.has(id);
  return {
    backend: id ?? backend, available: on, ...(on ? {} : {reason: 'no expressive voice provider is enabled'}), languages: provider?.languages ?? [],
    controls: provider?.controls ?? {}, deliveries: deliveries(on ? provider.deliveries : [], 'no enabled provider performs this'),
    cloning: on && provider.cloning ? {supported: true, requires: cloning.requires} : cloning,
  };
};

/**
 * What of a line's request (language, delivery, pitch) a backend can really do. Nothing is substituted: the
 * caller gets the unsupported parts and decides. Pauses are placed by the timeline, so every backend keeps them.
 */
export const negotiateVoice = (line, {backend = 'kokoro', brief, env} = {}) => {
  const capability = voiceCapabilities(backend, {env});
  const language = (line.language ?? brief?.language ?? 'en').toLowerCase().split(/[-_]/)[0];
  const delivery = line.delivery ?? brief?.narration?.delivery ?? 'conversational';
  if (!capability.deliveries[delivery]) throw new EngineError('BAD_REQUEST', `unknown delivery "${delivery}"`);
  const unsupported = [];
  const refuse = (control, value, reason) => unsupported.push({control, value, reason});
  const {languages} = capability;
  if (languages !== 'any' && !(Array.isArray(languages) ? languages.includes(language) : language === 'en')) {
    refuse('language', language, Array.isArray(languages) ? `${capability.backend} speaks only ${languages.join(', ') || 'no stated language'}` : `it is not stated that the configured model speaks "${language}"`);
  }
  if (!capability.deliveries[delivery].supported) refuse('delivery', delivery, capability.deliveries[delivery].reason);
  if (line.pitch !== undefined && line.pitch !== 0 && !capability.controls.pitch) refuse('pitch', line.pitch, `${capability.backend} has no pitch control`);
  return {backend: capability.backend, language, delivery, pauseAfter: line.pauseAfter ?? 0, supported: !unsupported.length, unsupported};
};

export const requireVoice = (line, options) => {
  const agreed = negotiateVoice(line, options);
  if (!agreed.supported) throw new EngineError('UNSUPPORTED', agreed.unsupported.map((u) => u.reason).join('; '), agreed.unsupported);
  return agreed;
};

/** Maps one narration line's direction onto a backend's controls, saying plainly what will not happen. */
export const directLine = (line, {backend = 'kokoro', brief, env} = {}) => {
  const capability = voiceCapabilities(backend, {env});
  const delivery = line.delivery ?? brief?.narration?.delivery ?? 'conversational';
  const state = capability.deliveries[delivery];
  if (!state) throw new EngineError('BAD_REQUEST', `unknown delivery "${delivery}"`);
  const warnings = [];
  if (!state.supported) warnings.push(`${capability.backend} cannot perform "${delivery}": ${state.reason}. Instead: ${ALTERNATIVES.join('; or ')}.`);
  const refused = negotiateVoice(line, {backend, brief, env}).unsupported.filter((u) => u.control !== 'delivery');
  warnings.push(...refused.map((u) => u.reason));
  if (line.emphasis?.length && backend === 'kokoro') warnings.push('emphasis words are not a Kokoro control; change the wording or punctuation and preview the line');
  const speed = line.speed ?? brief?.narration?.speed ?? 1;
  const clamped = Math.min(2, Math.max(0.5, speed));
  if (clamped !== speed) warnings.push(`speed ${speed} is outside 0.5 to 2; ${clamped} is used`);
  return {
    backend: capability.backend, supported: state.supported && !refused.length, delivery, voice: line.voice ?? brief?.narration?.voice ?? 'am_puck',
    speed: clamped, pauseAfter: line.pauseAfter ?? 0, warnings,
  };
};

export const synthesizeExpressive = async (request) => {
  const id = request?.provider ?? [...enabled.keys()][0];
  if (!enabled.has(id)) throw new EngineError('UNAVAILABLE', 'no expressive voice provider is enabled');
  const provider = providers.get(id);
  const delivery = request.delivery ?? 'conversational';
  if (!provider.deliveries.includes(delivery)) throw new EngineError('UNSUPPORTED', `${id} does not perform "${delivery}"`);
  if (request.cloneFrom !== undefined) {
    const consent = request.consent ?? {};
    if (!provider.cloning) throw new EngineError('UNSUPPORTED', `${id} does not clone voices`);
    if (!['speaker', 'by', 'date', 'scope'].every((k) => typeof consent[k] === 'string' && consent[k].trim())) {
      throw new EngineError('CONSENT_REQUIRED', 'cloning needs a consent record with speaker, by, date and scope');
    }
  }
  return provider.synthesize({...request, delivery});
};

/**
 * Enabled providers in the form the speaker's chain uses (see providers/voice.mjs). A provider says which
 * `languages` it speaks; one that states none is given no line, so nothing is read in the wrong language.
 */
export const expressiveChain = () => [...enabled.keys()].map((id) => {
  const provider = providers.get(id);
  return {
    id, remote: false, origin: 'local', model: provider.model ?? id, version: provider.version,
    languages: provider.languages ?? [], deliveries: provider.deliveries, controls: provider.controls ?? {}, speed: provider.speed ?? {min: 1, max: 1},
    voiceFor: (name) => name ?? provider.defaultVoice ?? 'default',
    cost: () => 0,
    async synthesize(request) {
      const {file} = await synthesizeExpressive({...request, provider: id});
      return readWav(readFileSync(file));
    },
  };
});

const loaded = new Set();
/**
 * The person's own setting for a render running in its own process: DRISHYAFORGE_EXPRESSIVE_MODULE is the absolute
 * path of a module whose default export is a provider, and DRISHYAFORGE_EXPRESSIVE_ENABLED_BY names who enabled it.
 */
export const loadExpressiveFromEnv = async (env = process.env) => {
  const {DRISHYAFORGE_EXPRESSIVE_MODULE: file, DRISHYAFORGE_EXPRESSIVE_ENABLED_BY: by} = env;
  if (!file || loaded.has(file)) return;
  if (!path.isAbsolute(file) || !existsSync(file)) throw new EngineError('PROVIDER_CONFIG', 'DRISHYAFORGE_EXPRESSIVE_MODULE must be the absolute path of a module');
  if (!by?.trim()) throw new EngineError('CONSENT_REQUIRED', 'set DRISHYAFORGE_EXPRESSIVE_ENABLED_BY to the person who enables this voice provider');
  const provider = (await import(pathToFileURL(file).href)).default;
  registerExpressiveProvider(provider);
  enableExpressiveProvider(provider.id, {by});
  loaded.add(file);
};
