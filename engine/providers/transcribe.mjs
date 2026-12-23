// Speech recognition by an OpenAI-compatible service: OpenAI, or a server on this machine that speaks the same API.
// Shape checked against OpenAI's API reference on 2026-12-23: multipart `file`, `model`, `response_format`,
// `timestamp_granularities[]`, `language`; word and segment times come from `verbose_json`. Never sent.
import {EngineError} from '../schema.mjs';
import {parseTranscript} from '../media/transcript.mjs';
import {baseUrl, isLoopback, requestJson} from './http.mjs';

// The reference states no size limit; this is a cautious one of ours.
export const MAX_UPLOAD = 25 * 1024 ** 2;
export const AUDIO_TYPES = {'.flac': 'audio/flac', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.mpeg': 'audio/mpeg', '.mpga': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.webm': 'video/webm'};

const price = (value) => (value !== undefined && value !== '' && Number(value) >= 0 ? Number(value) : undefined);

export const openaiTranscription = ({base = 'https://api.openai.com/v1', key, model, usdPerMinute, fetch, sleep, timeoutMs} = {}) => {
  const url = baseUrl(base);
  const local = isLoopback(url);
  const rate = local ? 0 : price(usdPerMinute);
  return {
    id: 'openai-transcription', remote: !local, model,
    cost: (seconds) => (rate === 0 ? 0 : rate === undefined || !(seconds > 0) ? NaN : (seconds / 60) * rate),
    async transcribe({data, extension, language, signal}) {
      const form = new FormData();
      form.set('file', new Blob([data], {type: AUDIO_TYPES[extension]}), `recording${extension}`);
      form.set('model', model);
      form.set('response_format', 'verbose_json');
      form.append('timestamp_granularities[]', 'word');
      form.append('timestamp_granularities[]', 'segment');
      if (language) form.set('language', language);
      const {body} = await requestJson(`${url}/audio/transcriptions`, {method: 'POST', body: form, signal, fetch, sleep, timeoutMs, maxBytes: 8 * 1024 ** 2,
        headers: key ? {authorization: `Bearer ${key}`} : {}});
      const billed = Number(body?.usage?.seconds);
      // The answer is untrusted: it goes through the same parser as an imported transcript file.
      const found = Array.isArray(body?.words) && body.words.length ? {words: body.words} : {segments: body?.segments};
      return {segments: parseTranscript(JSON.stringify(found), 'json'), ...(rate >= 0 && billed > 0 ? {costUsd: (billed / 60) * rate} : {})};
    },
  };
};

/** The adapter, or null when it is not fully configured. */
export const transcriberFromEnv = (env = {}, deps = {}) => {
  const base = baseUrl(env.DRISHYAFORGE_TRANSCRIBE_BASE_URL || 'https://api.openai.com/v1');
  // An OpenAI key is never sent to another host.
  const key = env.DRISHYAFORGE_TRANSCRIBE_API_KEY || (new URL(base).hostname === 'api.openai.com' ? env.OPENAI_API_KEY : undefined);
  const model = env.DRISHYAFORGE_TRANSCRIBE_MODEL;
  if (!model || (!key && !isLoopback(base))) return null;
  return openaiTranscription({base, key, model, usdPerMinute: env.DRISHYAFORGE_TRANSCRIBE_USD_PER_MINUTE, ...deps});
};

export const unavailable = () => new EngineError('UNAVAILABLE', 'no transcription service is configured; import an SRT, VTT or word-timing file instead');
