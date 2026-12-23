// Which language a line is in, what may speak it, and how its words are respelled for the voice. Captions always
// keep the written text. Nothing here promises how good a configured model sounds.
import {voiceFromEnv, VOICE_IDS} from '../providers/voice.mjs';
import {expressiveChain} from './voice.mjs';

export const baseLanguage = (language) => String(language || 'en').toLowerCase().split(/[-_]/)[0];
export const lineLanguage = (line, brief) => baseLanguage(line.language ?? brief?.language);

// Scripts the English-only local voice would read as noise or skip.
const UNREADABLE = /[\p{Script=Arabic}\p{Script=Bengali}\p{Script=Cyrillic}\p{Script=Devanagari}\p{Script=Gujarati}\p{Script=Gurmukhi}\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Kannada}\p{Script=Katakana}\p{Script=Malayalam}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Thai}]/u;
/** Whether the built-in voice can honestly read this: an English line with no text in another script. */
export const builtInReads = (text, language) => baseLanguage(language) === 'en' && !UNREADABLE.test(text);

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
      builtIn: language === 'en',
      providers: services.filter((s) => s.languages?.includes(language)).map((s) => ({id: s.id, local: !s.remote})),
      // Services that do not state their languages; the person has to check their model's own list.
      unstated: services.filter((s) => !s.languages).map((s) => s.id),
      recorded: true, captions: true,
    }];
  }));
};
