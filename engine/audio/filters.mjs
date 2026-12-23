// ffmpeg filter and argument builders. They write new derived files and never overwrite an original.
// The ffmpeg that ships with Remotion is a small build: it has loudnorm but no noise reduction, EQ or
// compressor, so those are refused unless the caller says which filters its own ffmpeg has.
import path from 'node:path';
import {EngineError} from '../schema.mjs';

export const BUNDLED_FILTERS = ['aformat', 'atrim', 'acopy', 'adelay', 'anullsrc', 'atempo', 'apad', 'amerge', 'amix', 'asetrate', 'asetpts', 'aresample', 'concat', 'loudnorm', 'pan', 'volume', 'silencedetect'];

const number = (v, min, max, name) => {
  if (!Number.isFinite(v) || v < min || v > max) throw new EngineError('BAD_REQUEST', `${name} must be from ${min} to ${max}`);
  return v;
};

/** `measured` is parseLoudnorm()'s result from a first pass; with it the second pass is linear and more accurate. */
export const loudnormFilter = ({targetLufs = -16, truePeakDb = -1, lra = 11} = {}, measured) => {
  const parts = [`I=${number(targetLufs, -70, -5, 'targetLufs')}`, `TP=${number(truePeakDb, -9, 0, 'truePeakDb')}`, `LRA=${number(lra, 1, 50, 'lra')}`];
  if (measured) {
    for (const [key, field] of [['measured_I', 'input_i'], ['measured_TP', 'input_tp'], ['measured_LRA', 'input_lra'], ['measured_thresh', 'input_thresh'], ['offset', 'target_offset']]) {
      parts.push(`${key}=${number(Number(measured[field]), -99, 99, field)}`);
    }
    parts.push('linear=true');
  }
  return `loudnorm=${parts.join(':')}`;
};

export const measureArgs = (input, options) => ['-hide_banner', '-protocol_whitelist', 'file', '-i', path.resolve(input), '-vn', '-af', `${loudnormFilter(options)}:print_format=json`, '-f', 'null', '-'];

/** The JSON block loudnorm prints at the end of its log. */
export const parseLoudnorm = (log) => {
  const block = /\{[^{}]*"input_i"[^{}]*\}/.exec(String(log))?.[0];
  if (!block) throw new EngineError('BAD_MEDIA', 'no loudness measurement in the ffmpeg output');
  return JSON.parse(block);
};

/** Optional clean-up chain: {highpassHz?, noiseReduction?: 'light'|'medium', eq?: [{hz, gainDb, q}], loudness?}. */
export const cleanupFilter = ({highpassHz, noiseReduction, eq = [], loudness} = {}, {filters = BUNDLED_FILTERS} = {}) => {
  const chain = [];
  const add = (name, text) => {
    if (!filters.includes(name)) throw new EngineError('UNSUPPORTED', `this ffmpeg has no "${name}" filter; the bundled build cannot do this, a full ffmpeg installed by you can`);
    chain.push(text);
  };
  if (highpassHz !== undefined) add('highpass', `highpass=f=${number(highpassHz, 20, 300, 'highpassHz')}`);
  if (noiseReduction !== undefined) {
    // Kept gentle: strong reduction makes speech watery.
    const amount = {light: 6, medium: 12}[noiseReduction];
    if (!amount) throw new EngineError('BAD_REQUEST', 'noiseReduction must be light or medium');
    add('afftdn', `afftdn=nr=${amount}:nf=-40`);
  }
  for (const band of eq) add('equalizer', `equalizer=f=${number(band.hz, 20, 20000, 'eq hz')}:t=q:w=${number(band.q ?? 1, 0.1, 10, 'eq q')}:g=${number(band.gainDb, -12, 12, 'eq gainDb')}`);
  if (loudness) add('loudnorm', loudnormFilter(loudness === true ? {} : loudness));
  if (!chain.length) throw new EngineError('BAD_REQUEST', 'choose at least one kind of clean-up');
  return chain.join(',');
};

export const derivedAudioArgs = (input, output, filter) => {
  const from = path.resolve(input), to = path.resolve(output);
  if (from === to) throw new EngineError('BAD_REQUEST', 'the output must be a new file, not the original');
  return ['-v', 'error', '-n', '-protocol_whitelist', 'file', '-i', from, '-vn', '-af', filter, '-ar', '48000', '-c:a', 'pcm_s16le', to];
};
