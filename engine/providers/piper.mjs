// Optional local voice through the Piper command line (github.com/OHF-Voice/piper1-gpl, GPL-3.0; the earlier
// rhasspy/piper is MIT). The person installs the program and picks voice models, each with its own licence;
// nothing is bundled or downloaded here, and Piper runs as a separate program. Contract used:
//   piper --model <voice.onnx> --output_file <out.wav> [--speaker <n>] [--length_scale <1/speed>] [--sentence_silence <s>], text on stdin.
// A delivery exists only where a model has a speaker recorded that way (for example the German "thorsten
// emotional" voices include whisper). Volume or speed are never used to imitate one.
import {spawn} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DELIVERIES, EngineError} from '../schema.mjs';
import {readWav} from './files.mjs';

const runPiper = (bin, args, {input, signal, timeoutMs = 300_000}) => new Promise((resolve, reject) => {
  // Piper is a Python program: without this it reads Devanagari or Gujarati in the system's code page on Windows.
  const child = spawn(bin, args, {stdio: ['pipe', 'ignore', 'pipe'], signal, env: {...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8'}});
  // Timed here: spawn's own timer is not cleared when the program fails to start, and would hold the process open.
  const timer = setTimeout(() => child.kill(), timeoutMs);
  child.on('error', () => clearTimeout(timer)).on('close', () => clearTimeout(timer));
  let log = '';
  child.stderr.on('data', (d) => { log = (log + d).slice(-500); });
  child.stdin.on('error', () => {});
  child.on('error', (error) => reject(signal?.aborted ? error : Object.assign(new EngineError('PROVIDER_CONFIG', `piper could not be started (${error.code}); check DRISHYAFORGE_PIPER_BIN`), {billable: false})));
  child.on('close', (code) => (code === 0 ? resolve() : reject(new EngineError('PROVIDER_FAILED', `piper stopped: ${log.trim() || code}`))));
  child.stdin.end(input);
});

export const baseLanguage = (language = 'en') => String(language).toLowerCase().split(/[-_]/)[0];

/** `voices` is {"hi": {"model": "/path/voice.onnx", "speakers": {"whisper": 7}}, ...}, keyed by language. */
export const parsePiperVoices = (value) => {
  let data = value;
  if (typeof value === 'string') { try { data = JSON.parse(value); } catch { data = null; } }
  const entries = Object.entries(data && typeof data === 'object' && !Array.isArray(data) ? data : {})
    .filter(([language, v]) => /^[a-z]{2,3}$/.test(language) && typeof v?.model === 'string' && path.isAbsolute(v.model)
      && Object.entries(v.speakers ?? {}).every(([d, id]) => DELIVERIES.includes(d) && Number.isInteger(id) && id >= 0));
  if (!entries.length) throw new EngineError('PROVIDER_CONFIG', 'DRISHYAFORGE_PIPER_VOICES must be JSON: {"<language>": {"model": "<absolute path>", "speakers": {"<delivery>": <number>}}}');
  return Object.fromEntries(entries);
};

/** `packs` is {language: pack} for voices installed from the catalogue, whose licences are known. */
export const piperSpeech = ({bin, voices, packs = {}, run = runPiper, timeoutMs}) => {
  const table = parsePiperVoices(voices);
  const deliveriesFor = (language) => {
    const voice = table[baseLanguage(language)];
    return voice ? [...new Set(['conversational', ...Object.keys(voice.speakers ?? {})])] : [];
  };
  return {
    id: 'piper', remote: false, origin: 'local', model: Object.entries(table).map(([l, v]) => `${l}:${path.basename(v.model)}:${JSON.stringify(v.speakers ?? {})}`).join(' '),
    languages: Object.keys(table), deliveries: [...new Set(Object.keys(table).flatMap(deliveriesFor))], deliveriesFor,
    speed: {min: 0.5, max: 2},
    rightsFor: (language) => {
      const pack = packs[baseLanguage(language)];
      return pack && {license: pack.licence, credit: pack.credit, url: pack.source, attributionRequired: /^CC-BY/.test(pack.licence)};
    },
    voiceFor: (name, language) => (table[baseLanguage(language)] ? baseLanguage(language) : null),
    cost: () => 0,
    async synthesize({text, delivery = 'conversational', speed = 1, language, pauseSeconds, signal}) {
      const voice = table[baseLanguage(language)];
      if (!voice) throw new EngineError('UNSUPPORTED', `piper has no voice configured for language "${language}"`);
      if (!deliveriesFor(language).includes(delivery)) throw new EngineError('UNSUPPORTED', `the ${baseLanguage(language)} piper voice does not perform "${delivery}"`);
      const dir = mkdtempSync(path.join(tmpdir(), 'df-piper-'));
      try {
        const out = path.join(dir, 'line.wav');
        const speaker = voice.speakers?.[delivery] ?? voice.speakers?.conversational;
        await run(bin, ['--model', voice.model, '--output_file', out,
          ...(speaker === undefined ? [] : ['--speaker', String(speaker)]),
          ...(speed === 1 ? [] : ['--length_scale', String(Math.round(1000 / speed) / 1000)]),
          ...(pauseSeconds === undefined ? [] : ['--sentence_silence', String(pauseSeconds)])],
        {input: `${text.replace(/\s+/g, ' ').trim()}\n`, signal, timeoutMs});
        return readWav(readFileSync(out));
      } finally {
        rmSync(dir, {recursive: true, force: true});
      }
    },
  };
};
