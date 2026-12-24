// Times the words of a finished take against its own text, with the best thing available here: the aligner the
// person installed (phone times), else their recogniser (word times), else the loudness of the sound itself
// (words placed where there is speech). The last is an estimate and is marked approximate.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {textUnits} from '../text-break.mjs';
import {EngineError} from '../schema.mjs';
import {alignWords} from './word-timings.mjs';
import {indicVisemes} from './visemes.mjs';

const round = (t) => Math.round(t * 1000) / 1000;

/** {rate, samples} of a WAV file as one channel from -1 to 1. Voices write 16-bit or floating-point sound. */
export const decodeWav = (data) => {
  if (data.toString('latin1', 0, 4) !== 'RIFF' || data.toString('latin1', 8, 12) !== 'WAVE') throw new EngineError('UNSUPPORTED', 'not a WAV file');
  let format, channels, rate, bits;
  for (let at = 12; at + 8 <= data.length;) {
    const id = data.toString('latin1', at, at + 4), size = data.readUInt32LE(at + 4);
    if (id === 'fmt ' && at + 24 <= data.length) {
      [format, channels, rate, bits] = [data.readUInt16LE(at + 8), data.readUInt16LE(at + 10), data.readUInt32LE(at + 12), data.readUInt16LE(at + 22)];
      if (format === 0xfffe && size >= 26) format = data.readUInt16LE(at + 32);
    } else if (id === 'data') {
      const float = format === 3 && bits === 32;
      if (!(float || (format === 1 && [16, 24, 32].includes(bits))) || !channels || !rate) throw new EngineError('UNSUPPORTED', 'this kind of WAV is not read');
      const width = bits / 8, count = Math.floor(Math.min(size, data.length - at - 8) / (width * channels));
      const read = float ? (o) => data.readFloatLE(o) : (o) => data.readIntLE(o, width) / 2 ** (bits - 1);
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) sum += read(at + 8 + (i * channels + c) * width);
        samples[i] = sum / channels;
      }
      return {rate, samples};
    }
    at += 8 + size + (size % 2);
  }
  throw new EngineError('UNSUPPORTED', 'the WAV file holds no sound');
};

/** Stretches of speech [[start, end]] in seconds: louder than a small share of the loudest moments. */
export const speechSpans = ({rate, samples}, {minGap = 0.12, minLength = 0.04} = {}) => {
  const step = Math.max(1, Math.round(rate * 0.01));
  const levels = [];
  for (let i = 0; i < samples.length; i += step) {
    let sum = 0;
    const end = Math.min(samples.length, i + step);
    for (let j = i; j < end; j++) sum += samples[j] * samples[j];
    levels.push(Math.sqrt(sum / (end - i)));
  }
  const loud = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.95)] ?? 0;
  const threshold = Math.max(0.005, loud * 0.1);
  const spans = [];
  levels.forEach((level, i) => {
    if (level < threshold) return;
    const start = (i * step) / rate, end = Math.min(samples.length, (i + 1) * step) / rate;
    const last = spans.at(-1);
    if (last && start - last[1] < minGap) last[1] = end; else spans.push([start, end]);
  });
  return spans.filter(([a, b]) => b - a >= minLength).map(([a, b]) => [round(a), round(b)]);
};

// How long a word takes compared with others: its sounds for Indic words, its letters otherwise.
const weight = (word) => indicVisemes(word)?.length || [...word.replace(/[^\p{L}\p{N}]/gu, '')].length || 1;

/** The line's words laid over the stretches of speech in proportion to their length. Every time is a guess. */
export const estimateWords = (text, spans) => {
  const words = textUnits(text, {words: true}).map((u) => u.text);
  const voiced = spans.reduce((n, [a, b]) => n + b - a, 0);
  if (!words.length || !(voiced > 0)) return [];
  const total = words.reduce((n, w) => n + weight(w), 0);
  // A moment counted through the speech only, back to a moment of the recording.
  const real = (t, ending) => {
    let left = t;
    for (const [a, b] of spans) {
      if (left < b - a - 1e-9 || (ending && left <= b - a + 1e-9)) return a + left;
      left -= b - a;
    }
    return spans.at(-1)[1];
  };
  let done = 0;
  return words.map((word) => {
    const from = (voiced * done) / total;
    done += weight(word);
    const to = (voiced * done) / total;
    let start = real(from), end = real(to, true);
    // A word is not spread over a pause: it stays in the stretch holding most of it.
    const inside = spans.map(([a, b]) => [Math.max(a, start), Math.min(b, end)]).filter(([a, b]) => b > a).sort((x, y) => y[1] - y[0] - (x[1] - x[0]))[0];
    if (inside) [start, end] = inside;
    return {text: word, start: round(start), end: round(end), approximate: true, confidence: null};
  });
};

/** 16 kHz 16-bit mono, which the recogniser reads. */
const forRecognition = ({rate, samples}, file) => {
  const length = Math.floor((samples.length * 16000) / rate);
  const data = Buffer.alloc(44 + length * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + length * 2, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
  data.writeUInt32LE(16000, 24); data.writeUInt32LE(32000, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write('data', 36); data.writeUInt32LE(length * 2, 40);
  for (let i = 0; i < length; i++) {
    const at = (i * rate) / 16000, j = Math.floor(at), p = at - j;
    const x = samples[j] * (1 - p) + (samples[j + 1] ?? samples[j]) * p;
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), 44 + i * 2);
  }
  writeFileSync(file, data);
};

/**
 * {words, phones?, method: 'aligner'|'recogniser'|'estimate', warnings} for one WAV take, or null when the file
 * cannot be read. A tool that fails is reported and the next way is used. Results are kept in `cacheDir`.
 */
export const alignSpeech = async (file, text, {language = 'en', aligner, transcriber, cacheDir, signal} = {}) => {
  const data = readFileSync(file);
  const ways = [aligner?.available() && (aligner.languages ?? []).includes(language) && 'aligner', transcriber?.available() && 'recogniser'].filter(Boolean);
  const kept = cacheDir && path.join(cacheDir, `${createHash('sha256').update(data).update(JSON.stringify([text, language, ways])).digest('hex').slice(0, 32)}.json`);
  if (kept && existsSync(kept)) return JSON.parse(readFileSync(kept, 'utf8'));
  let sound;
  try { sound = decodeWav(data); } catch (error) { if (error instanceof EngineError) return null; throw error; }
  const seconds = sound.samples.length / sound.rate;
  const warnings = [];
  let made;
  for (const way of ways) {
    try {
      if (way === 'aligner') {
        const found = await aligner.align(file, text, {language, seconds, signal});
        made = {words: found.words, ...(found.phones ? {phones: found.phones} : {}), method: way};
      } else {
        const dir = mkdtempSync(path.join(tmpdir(), 'df-align-'));
        try {
          const wav = path.join(dir, 'take.wav');
          forRecognition(sound, wav);
          const {words} = await transcriber.transcribe(wav, {language, signal});
          const lined = alignWords(text, words, {seconds});
          // A recogniser that heard something else entirely tells nothing about these words.
          if (lined.coverage < 0.5) throw new EngineError('TOOL_FAILED', 'the recognised words do not match the line');
          made = {words: lined.words, method: way};
        } finally {
          rmSync(dir, {recursive: true, force: true});
        }
      }
      break;
    } catch (error) {
      if (signal?.aborted || !(error instanceof EngineError)) throw error;
      warnings.push(`${way}: ${error.message}`);
    }
  }
  made ??= {words: estimateWords(text, speechSpans(sound)), method: 'estimate'};
  if (!made.words.length && !made.phones?.length) return null;
  const result = {...made, warnings};
  // A result reached only because a tool failed is not kept, so the next render tries the tool again.
  if (kept && !warnings.length) { mkdirSync(cacheDir, {recursive: true}); writeFileSync(kept, JSON.stringify(result)); }
  return result;
};
