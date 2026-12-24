// Phonemes for the languages the local voice (Kokoro) can speak besides English, through an eSpeak NG the person
// installed (GPL-3.0; run as a separate program, never bundled or linked). DRISHYAFORGE_ESPEAK_BIN names it.
// The spelling of the result follows misaki's EspeakG2P (Apache-2.0), which Kokoro's voices were prepared with.
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {EngineError} from '../schema.mjs';

/** Language code to eSpeak voice, for the languages Kokoro v1.0 has voices for and eSpeak can spell. */
export const ESPEAK_VOICES = Object.freeze({es: 'es', fr: 'fr-fr', hi: 'hi', it: 'it', pt: 'pt-br'});

const E2M = [['a^ɪ', 'I'], ['a^ʊ', 'W'], ['d^z', 'ʣ'], ['d^ʒ', 'ʤ'], ['e^ɪ', 'A'], ['o^ʊ', 'O'], ['s^s', 'S'], ['t^s', 'ʦ'], ['t^ʃ', 'ʧ'], ['ə^ʊ', 'Q'], ['ɔ^ɪ', 'Y']];

export const espeakAvailable = (env = process.env) => !!env.DRISHYAFORGE_ESPEAK_BIN && existsSync(env.DRISHYAFORGE_ESPEAK_BIN);

export const toKokoroSpelling = (ipa) => E2M.reduce((t, [from, to]) => t.replaceAll(from, to), ipa.replace(/\([a-z-]+\)/g, ''))
  .replace(/[\^-]/g, '').replace(/\s+/g, ' ').trim();

const runEspeak = (bin, args, input) => {
  const made = spawnSync(bin, args, {input, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 ** 2, windowsHide: true});
  if (made.error || made.status !== 0) throw new EngineError('TOOL_FAILED', `eSpeak NG stopped: ${made.error?.code ?? String(made.stderr).trim().slice(-300)}`);
  return made.stdout;
};

/** Text to the phoneme string Kokoro reads. Punctuation, which carries the pauses, is kept where it was. */
export const phonemize = (text, language, {env = process.env, run = runEspeak} = {}) => {
  const voice = ESPEAK_VOICES[language];
  if (!voice) throw new EngineError('UNSUPPORTED', `the local voice has no phoneme rules for "${language}"`);
  const bin = env.DRISHYAFORGE_ESPEAK_BIN;
  if (!bin) throw new EngineError('UNAVAILABLE', `speaking "${language}" with the local voice needs eSpeak NG: install it and set DRISHYAFORGE_ESPEAK_BIN to the espeak-ng program`);
  // Split at punctuation: eSpeak's command line drops it. The Devanagari full stops become full stops.
  const pieces = String(text).replace(/[।॥]/g, '.').split(/([.,;:!?…—"«»“”()]+)/);
  const out = pieces.map((piece, i) => {
    if (i % 2) return `${piece} `;
    if (!piece.trim()) return '';
    // -b 1: the input is UTF-8 whatever the system's code page is.
    return toKokoroSpelling(run(bin, ['-q', '-b', '1', '--ipa', '--tie=^', '-v', voice, '--stdin'], `${piece.trim()}\n`));
  }).join('');
  const phonemes = out.replace(/\s+([.,;:!?…])/g, '$1').replace(/\s+/g, ' ').trim();
  if (!/\p{L}/u.test(phonemes)) throw new EngineError('TOOL_FAILED', 'eSpeak NG returned no phonemes for this line');
  return phonemes;
};
