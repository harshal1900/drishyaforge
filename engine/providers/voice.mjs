// Speech services. Each adapter lists only the deliveries its documentation gives a control for.
//   {id, remote, model, origin, deliveries[], speed: {min, max}, voiceFor(name) -> id|null, cost(text) -> usd,
//    synthesize({text, voice, delivery, speed, pitch?, intensity?, emphasis?, signal}) -> {data (WAV), seconds}}
// `controls` names which of pitch, intensity and emphasis a service can be asked for.
// Request shapes checked against the providers' API references on 2026-12-23 (docs/PROVIDERS.md). Never sent.
import {installedPiperVoices} from '../audio/voice-packs.mjs';
import {existsSync} from 'node:fs';
import {EngineError} from '../schema.mjs';
import {readWav, wavFromPcm} from './files.mjs';
import {baseUrl, isLoopback, request} from './http.mjs';
import {parlerSpeech} from './parler.mjs';
import {piperSpeech} from './piper.mjs';

export const VOICE_IDS = ['openai-speech', 'elevenlabs', 'piper', 'indic-parler'];
/** "hi,gu" -> ['hi','gu']: the languages the person says their configured model speaks. Unset: not stated. */
const stated = (value) => (value ? {languages: String(value).toLowerCase().split(',').map((s) => s.trim().split('-')[0]).filter(Boolean)} : {});
const MAX_AUDIO = 64 * 1024 ** 2;
const KOKORO_NAME = /^[a-z]{2}_[a-z]{2,20}$/;

const price = (value) => (value !== undefined && value !== '' && Number(value) >= 0 ? Number(value) : undefined);
/** "am_puck=alloy,af_heart=coral" */
const pairs = (value) => new Map(String(value ?? '').split(',').map((p) => p.split('=').map((s) => s.trim())).filter((p) => p.length === 2 && p[0] && p[1]));

/** The service's voice for a project voice name. A local-voice name with no mapping falls to the default. */
const chooser = (map, fallback) => (name) => {
  const found = map.get(name) ?? (name && !KOKORO_NAME.test(name) ? name : fallback);
  return found && /^[\w-]{1,80}$/.test(found) ? found : null;
};

const INSTRUCTIONS = {
  quiet: 'Speak quietly and gently.', whisper: 'Whisper the whole line.', excited: 'Sound excited and energetic.',
  serious: 'Sound serious and measured.', sad: 'Sound sad and subdued.', emphatic: 'Speak emphatically, stressing the key words.',
};

/** POST {base}/audio/speech, spoken by OpenAI and by many local servers. */
export const openaiSpeech = ({base = 'https://api.openai.com/v1', key, model, voice, voices, instructions = false, usdPer1kChars, fetch, sleep, timeoutMs} = {}) => {
  const url = baseUrl(base);
  const local = isLoopback(url);
  const rate = local ? 0 : price(usdPer1kChars);
  return {
    id: 'openai-speech', remote: !local, model, origin: url,
    deliveries: ['conversational', ...(instructions ? Object.keys(INSTRUCTIONS) : [])], speed: {min: 0.25, max: 4},
    voiceFor: chooser(pairs(voices), voice),
    // The same instructions field also carries how high, how lively and what to stress.
    controls: instructions ? {pitch: true, intensity: true, emphasis: true} : {},
    cost: (text) => (rate === undefined ? NaN : (text.length / 1000) * rate),
    async synthesize({text, voice: name, delivery = 'conversational', speed = 1, pitch, intensity, emphasis, signal}) {
      const said = instructions ? [INSTRUCTIONS[delivery],
        pitch ? `Speak with a ${pitch < 0 ? 'lower' : 'higher'} pitch than usual.` : '',
        intensity && intensity !== 'medium' ? `Keep the emotion ${intensity === 'low' ? 'subdued' : 'strong'}.` : '',
        emphasis?.length ? `Stress these words: ${emphasis.join(', ')}.` : ''].filter(Boolean).join(' ') : '';
      const {data} = await request(`${url}/audio/speech`, {
        method: 'POST', signal, fetch, sleep, timeoutMs, maxBytes: MAX_AUDIO, accept: ['audio/', 'application/octet-stream'],
        headers: key ? {authorization: `Bearer ${key}`} : {},
        json: {model, input: text, voice: name, response_format: 'wav', ...(speed === 1 ? {} : {speed}), ...(said ? {instructions: said} : {})},
      });
      return readWav(data);
    },
  };
};

// Audio tags are documented for Eleven v3 and v4 only. There is none for sad, serious or emphatic.
const TAGS = {quiet: '[quietly]', whisper: '[whispers]', excited: '[excited]'};
const TAGGED_MODEL = /^eleven_v[34]/;

export const elevenLabsSpeech = ({base = 'https://api.elevenlabs.io/v1', key, model, voice, voices, usdPer1kChars, fetch, sleep, timeoutMs} = {}) => {
  const url = baseUrl(base);
  const rate = price(usdPer1kChars);
  const tagged = TAGGED_MODEL.test(model ?? '');
  return {
    id: 'elevenlabs', remote: true, model, origin: url,
    deliveries: ['conversational', ...(tagged ? Object.keys(TAGS) : [])], speed: {min: 0.7, max: 1.2},
    voiceFor: chooser(pairs(voices), voice),
    cost: (text) => (rate === undefined ? NaN : (text.length / 1000) * rate),
    async synthesize({text, voice: id, delivery = 'conversational', speed = 1, signal}) {
      if (!/^[\w-]{1,80}$/.test(id ?? '')) throw new EngineError('BAD_REQUEST', 'unknown voice id');
      const {data} = await request(`${url}/text-to-speech/${id}?output_format=pcm_24000`, {
        method: 'POST', signal, fetch, sleep, timeoutMs, maxBytes: MAX_AUDIO, accept: ['audio/', 'application/octet-stream'],
        headers: {'xi-api-key': key},
        json: {text: tagged && TAGS[delivery] ? `${TAGS[delivery]} ${text}` : text, model_id: model, ...(speed === 1 ? {} : {voice_settings: {speed}})},
      });
      return readWav(wavFromPcm(data.subarray(0, data.length - (data.length % 2)), 24_000));
    },
  };
};

/** The adapter for one id, or null when it is not fully configured. */
export const voiceFromEnv = (id, env = {}, deps = {}) => {
  if (id === 'openai-speech') {
    const base = baseUrl(env.DRISHYAFORGE_SPEECH_BASE_URL || 'https://api.openai.com/v1');
    // An OpenAI key is never sent to another host.
    const key = env.DRISHYAFORGE_SPEECH_API_KEY || (new URL(base).hostname === 'api.openai.com' ? env.OPENAI_API_KEY : undefined);
    const model = env.DRISHYAFORGE_SPEECH_MODEL, voice = env.DRISHYAFORGE_SPEECH_VOICE;
    if (!model || !voice || (!key && !isLoopback(base))) return null;
    return {...openaiSpeech({base, key, model, voice, voices: env.DRISHYAFORGE_SPEECH_VOICES, instructions: env.DRISHYAFORGE_SPEECH_INSTRUCTIONS === 'yes', usdPer1kChars: env.DRISHYAFORGE_SPEECH_USD_PER_1K_CHARS, ...deps}), ...stated(env.DRISHYAFORGE_SPEECH_LANGUAGES)};
  }
  if (id === 'elevenlabs') {
    const {ELEVENLABS_API_KEY: key, DRISHYAFORGE_ELEVENLABS_MODEL: model, DRISHYAFORGE_ELEVENLABS_VOICE_ID: voice} = env;
    if (!key || !model || !voice) return null;
    return {...elevenLabsSpeech({key, model, voice, voices: env.DRISHYAFORGE_ELEVENLABS_VOICES, usdPer1kChars: env.DRISHYAFORGE_ELEVENLABS_USD_PER_1K_CHARS, ...deps}), ...stated(env.DRISHYAFORGE_ELEVENLABS_LANGUAGES)};
  }
  if (id === 'piper') {
    const {DRISHYAFORGE_PIPER_BIN: bin, DRISHYAFORGE_PIPER_VOICES: given} = env;
    if (!bin) return null;
    // Voices named by the person, or else the catalogue packs they installed.
    const installed = given ? {} : installedPiperVoices(env);
    const voices = given || (Object.keys(installed).length ? Object.fromEntries(Object.entries(installed).map(([l, v]) => [l, {model: v.model}])) : null);
    if (!voices) return null;
    return piperSpeech({bin, voices, packs: Object.fromEntries(Object.entries(installed).map(([l, v]) => [l, v.pack])), run: deps.run, timeoutMs: deps.timeoutMs});
  }
  if (id === 'indic-parler') {
    const {DRISHYAFORGE_PARLER_PYTHON: python, DRISHYAFORGE_PARLER_MODEL: model} = env;
    if (!python || !model || !existsSync(model)) return null;
    return parlerSpeech({python, model, tokenizer: env.DRISHYAFORGE_PARLER_TOKENIZER, untestedEmotions: env.DRISHYAFORGE_PARLER_UNTESTED_EMOTIONS === 'yes', start: deps.start, timeoutMs: deps.timeoutMs});
  }
  return null;
};

export const TERMS = {
  'indic-parler': {env: 'DRISHYAFORGE_PARLER_TERMS', url: 'https://huggingface.co/ai4bharat/indic-parler-tts'},
  'openai-speech': {env: 'DRISHYAFORGE_SPEECH_TERMS', url: 'https://openai.com/policies/terms-of-use/'},
  elevenlabs: {env: 'DRISHYAFORGE_ELEVENLABS_TERMS', url: 'https://elevenlabs.io/terms-of-use'},
  // The licence that matters is the voice model's own.
  piper: {env: 'DRISHYAFORGE_PIPER_TERMS', url: 'https://github.com/OHF-Voice/piper1-gpl'},
};

/** The person's order of preference, configured ones only. The built-in local voice always comes after these. */
export const voiceChain = (env = {}, deps) => String(env.DRISHYAFORGE_VOICE_PROVIDERS ?? '').split(',').map((s) => s.trim())
  .map((id) => voiceFromEnv(id, env, deps)).filter(Boolean);
