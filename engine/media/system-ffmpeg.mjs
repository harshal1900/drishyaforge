// What an ffmpeg can do, asked in one place, and the person's own full ffmpeg for what the bundled one lacks (LUTs,
// motion analysis, stabilisation, sound clean-up). Named by DRISHYAFORGE_FFMPEG; nothing is searched for, installed or
// downloaded. Arguments only, never a shell string.
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {parseFilterList} from '../audio/ffmpeg-mix.mjs';
import {EngineError} from '../schema.mjs';

/** What each feature needs from whichever ffmpeg runs it. */
export const FFMPEG_FEATURES = {
  'sound mix': {filters: ['aformat', 'aresample', 'atrim', 'asetpts', 'adelay', 'apad', 'amix', 'volume']},
  'loudness correction': {filters: ['loudnorm']},
  'noise reduction': {filters: ['afftdn']},
  'high-pass, equaliser and compressor': {filters: ['highpass', 'equalizer', 'acompressor']},
  'low-pass, noise gate, de-esser and limiter': {filters: ['lowpass', 'agate', 'deesser', 'alimiter']},
  '3D LUT grading': {filters: ['lut3d'], encoders: ['libx264']},
  '1D LUT grading': {filters: ['lut1d'], encoders: ['libx264']},
  'LUT grading at part strength': {filters: ['lut3d', 'split', 'blend', 'format'], encoders: ['libx264']},
  'camera motion analysis': {filters: ['deshake']},
  'stabilisation (rotation and translation)': {filters: ['vidstabdetect', 'vidstabtransform'], encoders: ['libx264']},
};

/** Encoder names from `ffmpeg -hide_banner -encoders`. */
export const parseEncoderList = (text) => [...String(text).matchAll(/^\s*[VAS.][F.][S.][X.][B.][D.]\s+(?!=)([\w-]+)/gm)].map((m) => m[1]);

/** `run(args)` resolves to {stdout}. A list that cannot be read is empty, and `detected` says so: nothing is assumed. */
export const probeFfmpeg = async (run) => {
  const ask = async (args) => {
    try { return String((await run(args)).stdout ?? ''); } catch { return ''; }
  };
  const filters = parseFilterList(await ask(['-hide_banner', '-filters']));
  const encoders = parseEncoderList(await ask(['-hide_banner', '-encoders']));
  const version = /^ffmpeg version (\S+)/.exec(await ask(['-version']))?.[1];
  return {filters, encoders, version, detected: filters.length > 0};
};

/** Which features `tool` ({filters, encoders?}) offers. An unknown encoder list is not held against it. */
export const offered = (tool) => Object.keys(FFMPEG_FEATURES).filter((name) => !lacking(tool, FFMPEG_FEATURES[name]).length);

const lacking = (tool, {filters = [], encoders = []}) => [
  ...filters.filter((f) => !tool?.filters?.includes(f)),
  ...(tool?.encoders?.length ? encoders.filter((e) => !tool.encoders.includes(e)) : []),
];

const runBinary = (bin, args, {signal, timeoutMs = 1_800_000} = {}) => new Promise((resolve, reject) => {
  const child = spawn(bin, args, {stdio: ['ignore', 'pipe', 'pipe'], signal});
  // Timed here: spawn's own timer is not cleared when the program fails to start, and would hold the process open.
  const timer = setTimeout(() => child.kill(), timeoutMs);
  child.on('error', () => clearTimeout(timer)).on('close', () => clearTimeout(timer));
  let stdout = '', log = '';
  child.stdout.on('data', (d) => { if (stdout.length < 1_000_000) stdout += d; });
  child.stderr.on('data', (d) => { log = (log + d).slice(-500); });
  child.on('error', (error) => reject(signal?.aborted ? error : new EngineError('TOOL_FAILED', `ffmpeg could not be started (${error.code})`)));
  child.on('close', (code) => (code === 0 ? resolve({stdout}) : reject(new EngineError('TOOL_FAILED', `ffmpeg stopped: ${log.trim() || code}`))));
});

/** The person's ffmpeg as {run, filters, encoders, version}, or null when none is set. A wrong path is an error. */
export const userFfmpeg = async ({env = process.env} = {}) => {
  const bin = env.DRISHYAFORGE_FFMPEG;
  if (!bin) return null;
  if (!existsSync(bin)) throw new EngineError('UNAVAILABLE', 'DRISHYAFORGE_FFMPEG names a file that does not exist');
  const run = (args, options) => runBinary(bin, args, options);
  return {run, ...await probeFfmpeg(run)};
};

/** `{run, filters}` for a tool that has everything in `needed`, or a refusal that says what to set up. */
export const fullFfmpeg = async (needed, {given, env = process.env, encoders = []} = {}) => {
  const tool = given ?? await userFfmpeg({env});
  const missing = lacking(tool, {filters: needed, encoders});
  if (missing.length) {
    throw new EngineError('UNSUPPORTED', tool
      ? `the ffmpeg at DRISHYAFORGE_FFMPEG lacks "${missing.join(', ')}"; install a fuller build (see docs/MEDIA_INTAKE.md)`
      : `this needs the ffmpeg "${missing.join(', ')}", which the bundled build lacks; point DRISHYAFORGE_FFMPEG at a full ffmpeg you installed (see docs/MEDIA_INTAKE.md)`);
  }
  return tool;
};

/** A path inside a filter graph: escaped once for the option value and again for the graph. */
export const filterPath = (file) => String(file).replaceAll('\\', '/').replace(/[\\':]/g, '\\$&').replace(/[\\'[\],;]/g, '\\$&');
