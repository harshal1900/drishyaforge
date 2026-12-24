// Records narration for an episode, using config/voice.json plus the episode's own "voice" settings.
// Usage: node tts/narrate.mjs <episode.json> <project.json>
// Each episode and take has its own folder, <workspace>/cache/public/episodes/<episode>/<take>/, so videos never overwrite each other.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {importAddon} from '../engine/addons.mjs';
import {publicDir, root, voiceModelDir} from '../scripts/lib/workspace.mjs';
import {ESPEAK_VOICES, espeakAvailable} from '../engine/audio/espeak.mjs';
import {kokoroSpeak} from '../engine/audio/kokoro-speak.mjs';
import {source} from '../engine/ts.mjs';

const {withSpokenLines} = await source('studio/dialogue.ts');

const path = (p) => resolve(root, p);
const base = JSON.parse(readFileSync(path('config/voice.json'), 'utf8'));
const project = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], 'utf8')) : {};
const config = {...base, ...project.voice, pronunciations: {...base.pronunciations, ...project.voice?.pronunciations}};
// engine "none" makes a captions-only video: no speech, subtitle timing estimated from the text length.
const silent = config.engine === 'none';
if (!silent && config.engine !== 'kokoro') throw new Error(`Unsupported voice engine: ${config.engine}`);
if (!process.argv[2]) throw new Error('Give the episode.json file');
const spec = withSpokenLines(JSON.parse(readFileSync(process.argv[2], 'utf8')));
const languageOf = (speaker) => (speaker?.language ?? project.language ?? 'en').toLowerCase().split(/[-_]/)[0];
if (!silent) {
  const speakers = Object.values(spec.cast ?? {});
  for (const speaker of speakers.length ? speakers : [undefined]) {
    const language = languageOf(speaker);
    if (language === 'en') continue;
    if (!ESPEAK_VOICES[language] || !espeakAvailable()) {
      throw new Error(ESPEAK_VOICES[language]
        ? `The local voice speaks "${language}" only with eSpeak NG: install it and set DRISHYAFORGE_ESPEAK_BIN to the espeak-ng program.`
        : 'The local voice does not speak this language. Configure a voice that does, record it, or set "voice": {"engine": "none"} in project.json.');
    }
  }
}
// The "timestamped" export of the same model also reports when each sound is made, for lip-sync.
const timestamps = process.env.DRISHYAFORGE_KOKORO_TIMESTAMPS === 'yes';
if (!/^[\w-]+$/.test(spec.episode) || !/^[\w-]+$/.test(spec.take)) throw new Error('Spec needs a simple "episode" and "take" name');

// Spelling fixes apply to the spoken audio only; subtitles keep the original text.
const spoken = (text) =>
  Object.entries(config.pronunciations).reduce((t, [from, to]) => t.replace(new RegExp(`\\b${from}\\b`, 'g'), to), text);

const trim = (a) => {
  let s = 0, e = a.length - 1;
  while (s < e && Math.abs(a[s]) < 0.005) s++;
  while (e > s && Math.abs(a[e]) < 0.005) e--;
  return a.slice(Math.max(0, s - 480), Math.min(a.length, e + 960));
};

// Short subtitle phrases, timed by their share of the sentence's characters.
const phrases = (sentence, max = 52) => {
  if (sentence.length <= max) return [sentence];
  const words = sentence.split(' ');
  let best = 1, score = Infinity;
  for (let i = 1; i < words.length; i++) {
    const left = words.slice(0, i).join(' ').length;
    const s = Math.abs(left - sentence.length / 2) - (/[,:;]$/.test(words[i - 1]) ? 14 : 0);
    if (s < score) (score = s), (best = i);
  }
  return [words.slice(0, best), words.slice(best)].flatMap((w) => phrases(w.join(' '), max));
};

// Moves an estimated subtitle boundary to the nearest real pause in the recorded sentence.
const pauses = (audio, rate) => {
  const found = [], step = Math.round(rate * 0.01);
  let quiet = 0;
  for (let i = 0; i + step <= audio.length; i += step) {
    let sum = 0;
    for (let j = i; j < i + step; j++) sum += audio[j] * audio[j];
    if (Math.sqrt(sum / step) < 0.012) quiet++;
    else {
      if (quiet >= 6) found.push({end: i / rate, length: (quiet * step) / rate});
      quiet = 0;
    }
  }
  return found;
};

const dir = `${publicDir()}/episodes/${spec.episode}/${spec.take}`;
mkdirSync(path(dir), {recursive: true});
const previous = existsSync(path(`${dir}/narration.json`)) ? JSON.parse(readFileSync(path(`${dir}/narration.json`), 'utf8')) : {scenes: {}};
const known = new Map(Object.values(previous.scenes).flat().map((t) => [t.file, t]));
// Every finished line is noted at once, so a stopped run carries on from there.
const checkpoint = path(`${dir}/checkpoint.json`);
const done = existsSync(checkpoint) ? JSON.parse(readFileSync(checkpoint, 'utf8')) : {};
for (const t of Object.values(done)) known.set(t.file, t);
// Written under another name first, so a stop never leaves half a file.
const writeSafely = (file, text) => (writeFileSync(`${file}.partial`, text), renameSync(`${file}.partial`, file));

// Stands in for speech when there is no voice: silence of a comfortable reading length.
const quietTake = (text) => {
  const rate = 24000;
  const audio = new Float32Array(Math.round(rate * Math.max(1.5, [...text].length / 14)));
  return {sampling_rate: rate, audio, save: async function (file) { writeWav(file, this.audio, rate); }};
};
const writeWav = (file, samples, rate) => {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((x, i) => buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), 44 + i * 2));
  writeFileSync(file, buf);
};

let tts;
const load = async () => {
  if (silent) return {generate: async (text) => quietTake(text)};
  const {env} = await importAddon('tts', '@huggingface/transformers');
  const {KokoroTTS} = await importAddon('tts', 'kokoro-js');
  env.cacheDir = `${voiceModelDir()}/`;
  const model = await KokoroTTS.from_pretrained(`onnx-community/Kokoro-82M-v1.0-ONNX${timestamps ? '-timestamped' : ''}`, {dtype: 'fp32', device: 'cpu'});
  // kokoro-js lists only its English voices; the package also ships the others, one file each.
  const shipped = new URL('./node_modules/kokoro-js/voices/', import.meta.url);
  for (const v of [config.voice, ...Object.values(spec.cast ?? {}).map((c) => c.voice)]) {
    if (!/^[a-z]{2}_[a-z]+$/.test(v) || !(v in model.voices || existsSync(new URL(`${v}.bin`, shipped)))) throw new Error(`Unknown voice: ${v}`);
  }
  return model;
};

// How loud the line is, 15 times a second, to open a drawn mouth. This is not lip-sync.
const mouthLevels = (audio, rate, text) => {
  const mouthRate = 15, step = Math.round(rate / mouthRate);
  const rms = Array.from({length: Math.ceil(audio.length / step)}, (_, i) => Math.sqrt(audio.subarray(i * step, (i + 1) * step).reduce((s, x) => s + x * x, 0) / step));
  const top = Math.max(...rms);
  // Captions-only videos have no loudness, so the mouth moves in a regular pattern while the line shows.
  return {mouthRate, mouth: rms.map((x, i) => +(top > 0.001 ? x / top : [0.2, 0.8, 0.4, 0.1][i % 4]).toFixed(2))};
};

const scenes = {};
for (const scene of spec.scenes) {
  scenes[scene.id] = [];
  for (const [n, say] of (scene.say ?? []).entries()) {
    const speaker = spec.cast?.[scene.dialogue?.[n]?.who];
    const line = speaker ? {...config, voice: speaker.voice, speed: speaker.speed ?? config.speed} : config;
    const language = languageOf(speaker);
    // The file name covers the text and voice settings, so unchanged lines are not recorded again.
    const key = createHash('sha1').update(JSON.stringify([spoken(say), line, ...(language === 'en' ? [] : [language]), ...(timestamps ? ['timestamps'] : [])])).digest('hex').slice(0, 8);
    const file = `${scene.id}-${n + 1}-${key}.wav`;
    if (known.has(file) && existsSync(path(`${dir}/${file}`))) {
      scenes[scene.id].push({...known.get(file), say});
      continue;
    }
    tts ??= await load();
    const originals = say.split(/(?<=[.?!।])\s+|(?<=[。？！])/);
    const chunks = [], cues = [], phones = [];
    let timed = !silent;
    let result, at = 0;
    for (const [i, sentence] of spoken(say).split(/(?<=[.?!।])\s+|(?<=[。？！])/).entries()) {
      let times;
      if (silent) result = await tts.generate(sentence);
      else ({result, phones: times} = await kokoroSpeak(tts, sentence, {voice: line.voice, speed: line.speed, language}));
      if (i) {
        const pause = new Float32Array(Math.round(result.sampling_rate * config.sentencePauseSeconds));
        chunks.push(pause);
        at += pause.length / result.sampling_rate;
      }
      const audio = silent ? result.audio : trim(result.audio);
      chunks.push(audio);
      if (times) {
        // Sounds are timed in the untrimmed sentence; the trim and what came before move them.
        const shift = at - (audio.byteOffset - result.audio.byteOffset) / 4 / result.sampling_rate;
        phones.push(...times.map((p) => ({text: p.text, start: +Math.max(at, p.start + shift).toFixed(3), end: +Math.min(at + audio.length / result.sampling_rate, p.end + shift).toFixed(3)})).filter((p) => p.end > p.start));
      } else timed = false;
      const seconds = audio.length / result.sampling_rate;
      const parts = phrases(originals[i]);
      const total = parts.join('').length;
      const quiet = pauses(audio, result.sampling_rate);
      const begin = at;
      let share = 0, start = 0, measured = i > 0 || cues.length === 0;
      for (const [k, text] of parts.entries()) {
        share += text.length;
        let end = (seconds * share) / total, found = false;
        if (k < parts.length - 1) {
          const near = quiet.filter((q) => q.end > start + 0.4 && Math.abs(q.end - end) < 0.8).sort((a, b) => Math.abs(a.end - end) - a.length - (Math.abs(b.end - end) - b.length))[0];
          if (near) (end = near.end - 0.03), (found = true);
        }
        cues.push({text, start: +(begin + start).toFixed(3), end: +(begin + end).toFixed(3), measured});
        start = end;
        measured = found;
      }
      at = begin + seconds;
    }
    for (const [i, cue] of cues.entries()) cue.end = cues[i + 1]?.start ?? +(cue.end + 0.3).toFixed(3);
    const all = new Float32Array(chunks.reduce((s, c) => s + c.length, 0));
    chunks.reduce((pos, c) => (all.set(c, pos), pos + c.length), 0);
    let sum = 0, count = 0, peak = 0;
    for (const x of all) {
      peak = Math.max(peak, Math.abs(x));
      if (Math.abs(x) > 0.01) { sum += x * x; count++; }
    }
    const gain = silent ? 0 : Math.min(10 ** (config.loudnessDb / 20) / Math.sqrt(sum / count), 0.97 / peak);
    const seconds = all.length / result.sampling_rate;
    result.audio = all.map((x) => x * gain);
    await result.save(path(`${dir}/partial-${file}`));
    renameSync(path(`${dir}/partial-${file}`), path(`${dir}/${file}`));
    scenes[scene.id].push({say, file, seconds, cues, ...(scene.dialogue ? mouthLevels(result.audio, result.sampling_rate, say) : {}), ...(timed && phones.length ? {phones} : {})});
    done[file] = scenes[scene.id].at(-1);
    writeSafely(checkpoint, JSON.stringify(done));
    console.log('recorded', scene.id, n + 1, seconds.toFixed(2), 's');
  }
}
writeSafely(path(`${dir}/narration.json`), JSON.stringify({voice: config.voice, scenes}, null, 2) + '\n');
rmSync(checkpoint, {force: true});
console.log('narration ready:', dir);
