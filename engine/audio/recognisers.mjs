// Optional local speech recognition and forced alignment through programs the person installed. Nothing is bundled
// or downloaded, models keep their own licences, and audio stays on this machine. Mock tested only.
//   whisper.cpp (MIT):              whisper-cli -m <model> -f <16 kHz wav> -l <lang> -ml 1 -sow -ojf -of <base>
//   Montreal Forced Aligner (MIT):  mfa align_one <wav> <txt> <dictionary> <acoustic model> <out.json> --output_format json
import {spawn} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {registerTranscriber} from '../media/transcribe.mjs';
import {EngineError} from '../schema.mjs';
import {whisperModelPath} from './whisper-models.mjs';
import {alignWords} from './word-timings.mjs';

const runTool = (bin, args, {signal, timeoutMs = 1_800_000} = {}) => new Promise((resolve, reject) => {
  const child = spawn(bin, args, {stdio: ['ignore', 'ignore', 'pipe'], signal});
  // Timed here: spawn's own timer is not cleared when the program fails to start, and would hold the process open.
  const timer = setTimeout(() => child.kill(), timeoutMs);
  child.on('error', () => clearTimeout(timer)).on('close', () => clearTimeout(timer));
  let log = '';
  child.stderr.on('data', (d) => { log = (log + d).slice(-500); });
  child.on('error', (error) => reject(signal?.aborted ? error : new EngineError('TOOL_FAILED', `${path.basename(bin)} could not be started (${error.code})`)));
  child.on('close', (code) => (code === 0 ? resolve() : reject(new EngineError('TOOL_FAILED', `${path.basename(bin)} stopped: ${log.trim() || code}`))));
});

const scratch = async (work) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-speech-'));
  try { return await work(dir); } finally { rmSync(dir, {recursive: true, force: true}); }
};
const round = (t) => Math.round(t * 1000) / 1000;
const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { throw new EngineError('TOOL_FAILED', 'the tool wrote no readable result'); }
};

/** One word per segment; its confidence is the mean probability of its tokens. */
export const parseWhisperCpp = (data) => (data?.transcription ?? []).flatMap((s) => {
  const text = String(s.text ?? '').trim();
  const start = Number(s.offsets?.from) / 1000, end = Number(s.offsets?.to) / 1000;
  if (!text || /^\[.*\]$|^\(.*\)$/.test(text) || !(end >= start)) return [];
  const p = (s.tokens ?? []).filter((t) => !/^\[_/.test(t.text ?? '') && Number.isFinite(t.p)).map((t) => t.p);
  return [{text, start: round(start), end: round(end), ...(p.length ? {confidence: round(p.reduce((a, b) => a + b, 0) / p.length)} : {})}];
});

export const whisperCpp = ({bin, model, run = runTool}) => ({
  id: 'whisper-cpp', local: true,
  available: () => !!bin && !!model && existsSync(bin) && existsSync(model),
  async transcribe(file, {language = 'en', seconds = 0, signal} = {}) {
    const code = String(language).toLowerCase().split(/[-_]/)[0];
    if (!/^[a-z]{2,3}$/.test(code)) throw new EngineError('BAD_REQUEST', 'language must be an ISO 639 code such as "hi"');
    if (path.extname(file).toLowerCase() !== '.wav') throw new EngineError('UNSUPPORTED', 'give a 16 kHz WAV; extract the sound first');
    if (code !== 'en' && /\.en[.-]/.test(path.basename(model))) throw new EngineError('UNSUPPORTED', `this model recognises English only, not "${code}"`);
    return scratch(async (dir) => {
      const base = path.join(dir, 'out');
      // A long recording is given longer: at least half an hour, or four times its length.
      await run(bin, ['-m', model, '-f', path.resolve(file), '-l', code, '-ml', '1', '-sow', '-ojf', '-of', base], {signal, timeoutMs: Math.max(1_800_000, (seconds || 0) * 4000)});
      const words = parseWhisperCpp(readJson(`${base}.json`));
      if (!words.length) throw new EngineError('TOOL_FAILED', 'no speech was recognised');
      return {words};
    });
  },
});

export const parseMfa = (data) => (data?.tiers?.words?.entries ?? [])
  .filter((e) => e[2] && !/^<.*>$/.test(e[2]))
  .map(([start, end, text]) => ({text: String(text), start: round(start), end: round(end), confidence: null}));

/** The phone tier, which gives mouth shapes their timing. */
export const parseMfaPhones = (data) => (data?.tiers?.phones?.entries ?? [])
  .filter((e) => e[2] && Number.isFinite(e[0]) && e[1] >= e[0])
  .map(([start, end, text]) => ({text: String(text), start: round(start), end: round(end)}));

/** `models` is {"hi": {"dictionary": "...", "acoustic": "..."}}. MFA gives no scores, so confidence stays null. */
export const mfaAligner = ({bin, models = {}, run = runTool}) => ({
  id: 'mfa', local: true,
  languages: Object.keys(models),
  available: () => !!bin && existsSync(bin) && Object.keys(models).length > 0,
  /** The line's own wording comes back with times; words the aligner missed are marked approximate. */
  async align(file, text, {language = 'en', seconds, signal} = {}) {
    const model = models[String(language).toLowerCase().split(/[-_]/)[0]];
    if (!model?.dictionary || !model?.acoustic) throw new EngineError('UNSUPPORTED', `no alignment model is configured for "${language}"`);
    if (typeof text !== 'string' || !text.trim()) throw new EngineError('BAD_REQUEST', 'give the words that are spoken');
    return scratch(async (dir) => {
      const words = path.join(dir, 'line.txt'), out = path.join(dir, 'line.json');
      writeFileSync(words, text);
      await run(bin, ['align_one', path.resolve(file), words, model.dictionary, model.acoustic, out, '--output_format', 'json'], {signal});
      const made = readJson(out);
      const timings = parseMfa(made), phones = parseMfaPhones(made);
      if (!timings.length) throw new EngineError('TOOL_FAILED', 'nothing could be aligned');
      return {...alignWords(text, timings, {seconds}), ...(phones.length ? {phones} : {}), aligner: 'mfa'};
    });
  },
});

/** Reads the person's settings; registers the recogniser when configured. Returns what is usable. */
export const localSpeechFromEnv = (env = process.env, {run} = {}) => {
  const {DRISHYAFORGE_WHISPER_BIN: whisper, DRISHYAFORGE_WHISPER_MODEL: wanted, DRISHYAFORGE_MFA_BIN: mfa, DRISHYAFORGE_MFA_MODELS: json} = env;
  const model = wanted && whisperModelPath(wanted, env);
  let models = {};
  try { models = JSON.parse(json || '{}'); } catch { throw new EngineError('PROVIDER_CONFIG', 'DRISHYAFORGE_MFA_MODELS must be JSON'); }
  const transcriber = whisper && model ? whisperCpp({bin: whisper, model, run}) : null;
  if (transcriber) registerTranscriber(transcriber);
  return {transcriber, aligner: mfa && Object.keys(models).length ? mfaAligner({bin: mfa, models, run}) : null};
};
