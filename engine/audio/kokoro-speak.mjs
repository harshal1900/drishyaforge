// One sentence through the local Kokoro voice. English goes through kokoro-js as before; other languages are
// spelled by the person's eSpeak NG. With the "timestamped" model the result also says when each sound is made.
// Imports nothing of kokoro-js, so it is tested with a stand-in.
import {phonemize} from './espeak.mjs';

/** Below the model's 510 phoneme limit, past which it would cut the line short without saying so. */
export const CHUNK_CHARACTERS = 250;
/** Samples per duration frame of the timestamped model, at 24 kHz. */
export const FRAME_SAMPLES = 600;

/** A long sentence in pieces, broken after punctuation where possible, otherwise at a space. */
export const chunkText = (text, max = CHUNK_CHARACTERS) => {
  const out = [];
  let rest = String(text).trim();
  while (rest.length > max) {
    const head = rest.slice(0, max + 1);
    const at = Math.max(...[...head.matchAll(/[,;:—।.!?]\s/g)].map((m) => m.index + 1), -1);
    const cut = at > max / 3 ? at : head.lastIndexOf(' ') > 0 ? head.lastIndexOf(' ') : max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return rest ? [...out, rest] : out;
};

// Kokoro writes some two-sound units as one letter; mouth shapes need the sounds.
const SOUNDS = {A: 'eɪ', I: 'aɪ', O: 'oʊ', W: 'aʊ', Y: 'ɔɪ', Q: 'əʊ'};
const MODIFIER = /^[ˈˌːˑʰʲʷ̩̃̚]$/u;
const round = (t) => Math.round(t * 1000) / 1000;

/**
 * [{text, start, end}] in seconds from the phoneme characters the model was given and its frames per token
 * (with one token before and after). Stress and length marks lengthen the sound next to them. Null when the
 * numbers do not describe this audio, so nothing wrong is passed on as measured.
 */
export const phoneTimes = (chars, durations, samples, rate = 24000) => {
  if (chars.length + 2 !== durations.length) return null;
  const total = durations.reduce((n, d) => n + d, 0) * FRAME_SAMPLES;
  if (!(Math.abs(total - samples) <= Math.max(FRAME_SAMPLES * 4, samples * 0.05))) return null;
  const phones = [];
  let at = (durations[0] * FRAME_SAMPLES) / rate, carried;
  chars.forEach((c, i) => {
    const length = (durations[i + 1] * FRAME_SAMPLES) / rate;
    const from = at;
    at += length;
    if (MODIFIER.test(c)) {
      if (c === 'ˈ' || c === 'ˌ') carried ??= from;
      else if (phones.length) phones.at(-1).end = round(at);
      return;
    }
    if (!/\p{L}/u.test(c)) { carried = undefined; return; }
    const start = carried ?? from;
    carried = undefined;
    const sounds = [...(SOUNDS[c] ?? (c === 'ᵊ' ? 'ə' : c))];
    sounds.forEach((s, k) => phones.push({text: s, start: round(start + ((at - start) * k) / sounds.length), end: round(start + ((at - start) * (k + 1)) / sounds.length)}));
  });
  return phones;
};

/** Watches what a loaded model was given and gave back, without changing either. */
const watched = (tts) => {
  if (tts.seen) return tts.seen;
  const seen = {};
  const {tokenizer, model} = tts;
  if (tokenizer && model) {
    tts.tokenizer = (phonemes, options) => { seen.phonemes = phonemes; return tokenizer(phonemes, options); };
    tts.model = async (inputs) => { const out = await model(inputs); seen.durations = out?.durations?.data; return out; };
    // The tokenizer drops characters it does not know; only the ones it keeps have a duration.
    const kept = new Map();
    seen.keeps = (c) => {
      if (!kept.has(c)) kept.set(c, tokenizer(c, {truncation: true}).input_ids.dims.at(-1) === 3);
      return kept.get(c);
    };
  }
  return (tts.seen = seen);
};

/**
 * {result, phones?}: `result` is the model's audio object ({audio, sampling_rate, save}) with the whole sentence
 * in it, `phones` the time of each sound when the model reports durations.
 */
export const kokoroSpeak = async (tts, text, {voice, speed, language = 'en', env = process.env, phonemes = phonemize} = {}) => {
  const seen = watched(tts);
  const results = [], phones = [];
  let samples = 0, timed = true;
  for (const chunk of chunkText(text)) {
    seen.durations = undefined;
    let result;
    if (language === 'en') result = await tts.generate(chunk, {voice, speed});
    else {
      const {input_ids: ids} = tts.tokenizer(phonemes(chunk, language, {env}), {truncation: true});
      if (ids.dims.at(-1) >= 512) throw new Error(`a piece of this line is too long for the voice; add punctuation: ${chunk.slice(0, 60)}…`);
      result = await tts.generate_from_ids(ids, {voice, speed});
    }
    const found = seen.durations && phoneTimes([...seen.phonemes].filter(seen.keeps), Array.from(seen.durations, Number), result.audio.length, result.sampling_rate);
    if (found) {
      const offset = samples / result.sampling_rate;
      phones.push(...found.map((p) => ({text: p.text, start: round(p.start + offset), end: round(p.end + offset)})));
    } else timed = false;
    samples += result.audio.length;
    results.push(result);
  }
  const [result] = results;
  if (results.length > 1) {
    const all = new Float32Array(samples);
    results.reduce((at, r) => (all.set(r.audio, at), at + r.audio.length), 0);
    result.audio = all;
  }
  return {result, ...(timed && phones.length ? {phones} : {})};
};
