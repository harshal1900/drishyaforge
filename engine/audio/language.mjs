// Which language a line is in, what may speak it, and how its words are respelled for the voice. Captions always
// keep the written text. Nothing here promises how good a configured model sounds.
import {voiceFromEnv, VOICE_IDS} from '../providers/voice.mjs';
import {ESPEAK_VOICES, espeakAvailable} from './espeak.mjs';
import {expressiveChain} from './voice.mjs';

export const baseLanguage = (language) => String(language || 'en').toLowerCase().split(/[-_]/)[0];
export const lineLanguage = (line, brief) => baseLanguage(line.language ?? brief?.language);

// Scripts the local voice would read as noise or skip. Hindi is read from Devanagari and Latin letters.
const UNREADABLE = /[\p{Script=Arabic}\p{Script=Bengali}\p{Script=Cyrillic}\p{Script=Devanagari}\p{Script=Gujarati}\p{Script=Gurmukhi}\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Kannada}\p{Script=Katakana}\p{Script=Malayalam}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Thai}]/u;
const DEVANAGARI = /[\p{Script=Devanagari}\u0964\u0965]/gu;

/** What the local voice speaks here: English, and with the person's eSpeak NG the other languages it has voices for. */
export const builtInLanguages = (env = process.env) => ['en', ...(espeakAvailable(env) ? Object.keys(ESPEAK_VOICES) : [])];

/** Whether the local voice can honestly read this: a language it speaks here, with no text in a script it cannot. */
export const builtInReads = (text, language, env = process.env) => {
  const code = baseLanguage(language);
  return builtInLanguages(env).includes(code) && !UNREADABLE.test(code === 'hi' ? text.replace(DEVANAGARI, ' ') : text);
};

// The local voice's default per language, woman then man. French has one voice.
const DEFAULT_VOICES = {es: ['ef_dora', 'em_alex'], fr: ['ff_siwis', 'ff_siwis'], hi: ['hf_alpha', 'hm_omega'], it: ['if_sara', 'im_nicola'], pt: ['pf_dora', 'pm_alex']};
const PREFIX = {es: 'e', fr: 'f', hi: 'h', it: 'i', pt: 'p'};

/** A local voice made for the line's language: the one asked for, or the default of the same gender. */
export const builtInVoice = (voice, language) => {
  const defaults = DEFAULT_VOICES[language];
  if (!defaults || (voice?.startsWith(PREFIX[language]) && /^.[fm]_/.test(voice))) return voice;
  return defaults[/^.m_/.test(voice ?? '') ? 1 : 0];
};

const table = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * `brief.narration.pronunciations` is {written: spoken}, or the same under a language code ({"hi": {...}});
 * `line.pronunciations` wins over both. Whole words only, in any script (a vowel sign is part of its word),
 * longest first and in one pass, so one respelling is never respelled again.
 */
export const spokenText = (line, brief) => {
  const shared = table(brief?.narration?.pronunciations);
  const words = new Map();
  for (const source of [shared, table(shared[lineLanguage(line, brief)]), table(line.pronunciations)]) {
    for (const [from, to] of Object.entries(source)) if (from && typeof to === 'string') words.set(from.normalize('NFC'), to);
  }
  if (!words.size) return line.text;
  const any = [...words.keys()].sort((a, b) => b.length - a.length).map(escape).join('|');
  return line.text.normalize('NFC').replace(new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])(?:${any})(?![\\p{L}\\p{M}\\p{N}_])`, 'gu'), (word) => words.get(word));
};

/** Who can speak each language here, as configured. Recorded takes and captions work in any language. */
export const voiceLanguages = ({env = process.env, languages = ['en', 'hi', 'gu']} = {}) => {
  const services = [...VOICE_IDS.map((id) => voiceFromEnv(id, env)).filter(Boolean), ...expressiveChain()];
  return Object.fromEntries(languages.map((code) => {
    const language = baseLanguage(code);
    return [language, {
      builtIn: builtInLanguages(env).includes(language),
      providers: services.filter((s) => s.languages?.includes(language)).map((s) => ({id: s.id, local: !s.remote})),
      // Services that do not state their languages; the person has to check their model's own list.
      unstated: services.filter((s) => !s.languages).map((s) => s.id),
      recorded: true, captions: true,
    }];
  }));
};

/**
 * What can be asked of the voice in each language, from what is set up here: each service in line with its
 * deliveries, pace and controls, and the local voice last. An empty list means captions or your own recording.
 */
export const voiceOptions = ({env = process.env, languages = ['en', 'hi', 'gu'], localOnly = false} = {}) => {
  const services = [...VOICE_IDS.map((id) => voiceFromEnv(id, env)).filter(Boolean), ...expressiveChain()].filter((s) => !localOnly || !s.remote);
  return Object.fromEntries(languages.map((code) => {
    const language = baseLanguage(code);
    const found = services.filter((s) => !s.languages || s.languages.includes(language)).map((s) => ({
      id: s.id, local: !s.remote, ...(s.languages ? {} : {languageStated: false}), deliveries: s.deliveriesFor?.(language) ?? s.deliveries, pace: s.speed,
      pitch: !!s.controls?.pitch, intensity: !!s.controls?.intensity, emphasis: !!s.controls?.emphasis,
    }));
    if (builtInLanguages(env).includes(language)) {
      found.push({id: 'kokoro', local: true, deliveries: ['conversational'], pace: {min: 0.5, max: 2}, pitch: false, intensity: false, emphasis: false,
        voices: DEFAULT_VOICES[language] ?? ['af_heart', 'am_puck']});
    }
    return [language, found];
  }));
};
