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

/** Each clean-up step and the ffmpeg filter it needs, in the order they are applied. */
export const PROCESSING_STEPS = Object.freeze({highpassHz: 'highpass', lowpassHz: 'lowpass', noiseReduction: 'afftdn', gate: 'agate', eq: 'equalizer', deEss: 'deesser', compressor: 'acompressor', limiter: 'alimiter'});

const linear = (db) => Math.round(10 ** (db / 20) * 1e6) / 1e6;

const addSteps = (options, add) => {
  // A misspelt step would otherwise be silently ignored.
  const unknown = Object.keys(options).filter((key) => !Object.hasOwn(PROCESSING_STEPS, key));
  if (unknown.length) throw new EngineError('BAD_REQUEST', `unknown sound processing "${unknown.join(', ')}"; use ${Object.keys(PROCESSING_STEPS).join(', ')}`);
  const {highpassHz, lowpassHz, noiseReduction, gate, eq = [], deEss, compressor, limiter} = options;
  if (highpassHz !== undefined) add('highpass', `highpass=f=${number(highpassHz, 20, 300, 'highpassHz')}`);
  if (lowpassHz !== undefined) add('lowpass', `lowpass=f=${number(lowpassHz, 1000, 20000, 'lowpassHz')}`);
  if (noiseReduction !== undefined) {
    // Kept gentle: strong reduction makes speech watery.
    const amount = {light: 6, medium: 12}[noiseReduction];
    if (!amount) throw new EngineError('BAD_REQUEST', 'noiseReduction must be light or medium');
    add('afftdn', `afftdn=nr=${amount}:nf=-40`);
  }
  if (gate) {
    const {thresholdDb = -45, ratio = 2, attackMs = 10, releaseMs = 250} = gate === true ? {} : gate;
    add('agate', `agate=threshold=${linear(number(thresholdDb, -60, -20, 'gate thresholdDb'))}:ratio=${number(ratio, 1, 9, 'gate ratio')}:attack=${number(attackMs, 0.01, 9000, 'gate attackMs')}:release=${number(releaseMs, 0.01, 9000, 'gate releaseMs')}`);
  }
  if (!Array.isArray(eq) || eq.length > 8) throw new EngineError('BAD_REQUEST', 'eq is a list of at most 8 bands');
  for (const band of eq) add('equalizer', `equalizer=f=${number(band.hz, 20, 20000, 'eq hz')}:t=q:w=${number(band.q ?? 1, 0.1, 10, 'eq q')}:g=${number(band.gainDb, -12, 12, 'eq gainDb')}`);
  if (deEss !== undefined) {
    const strength = {light: 0.3, medium: 0.5}[deEss];
    if (!strength) throw new EngineError('BAD_REQUEST', 'deEss must be light or medium');
    add('deesser', `deesser=i=${strength}`);
  }
  if (compressor) {
    // Gentle defaults, so speech keeps its character.
    const {thresholdDb = -18, ratio = 2.5, attackMs = 15, releaseMs = 180, makeupDb = 0} = compressor === true ? {} : compressor;
    add('acompressor', `acompressor=threshold=${linear(number(thresholdDb, -60, 0, 'thresholdDb'))}:ratio=${number(ratio, 1, 20, 'ratio')}:attack=${number(attackMs, 0.01, 2000, 'attackMs')}:release=${number(releaseMs, 0.01, 9000, 'releaseMs')}:makeup=${linear(number(makeupDb, 0, 24, 'makeupDb'))}`);
  }
  if (limiter) {
    const {ceilingDb = -1} = limiter === true ? {} : limiter;
    add('alimiter', `alimiter=limit=${linear(number(ceilingDb, -12, 0, 'limiter ceilingDb'))}:level=false`);
  }
};

/**
 * Optional clean-up chain: {highpassHz?, lowpassHz?, noiseReduction?: 'light'|'medium', gate?: true|{thresholdDb,
 * ratio, attackMs, releaseMs}, eq?: [{hz, gainDb, q}], deEss?: 'light'|'medium',
 * compressor?: true|{thresholdDb, ratio, attackMs, releaseMs, makeupDb}, limiter?: true|{ceilingDb}, loudness?}. A missing filter is refused.
 */
export const cleanupFilter = (options = {}, {filters = BUNDLED_FILTERS} = {}) => {
  const chain = [];
  const add = (name, text) => {
    if (!filters.includes(name)) throw new EngineError('UNSUPPORTED', `this ffmpeg has no "${name}" filter; the bundled build cannot do this, a full ffmpeg installed by you can`);
    chain.push(text);
  };
  const {loudness, ...steps} = options;
  addSteps(steps, add);
  if (loudness) add('loudnorm', loudnormFilter(loudness === true ? {} : loudness));
  if (!chain.length) throw new EngineError('BAD_REQUEST', 'choose at least one kind of clean-up');
  return chain.join(',');
};

/** The same steps inside a mix: what this ffmpeg lacks is left out and named in `skipped`, never imitated. */
export const processingChain = (options, {filters = BUNDLED_FILTERS} = {}) => {
  const chain = [], skipped = [];
  if (options) addSteps(options, (name, text) => (filters.includes(name) ? chain.push(text) : skipped.push(name)));
  return {chain, skipped};
};

export const derivedAudioArgs = (input, output, filter) => {
  const from = path.resolve(input), to = path.resolve(output);
  if (from === to) throw new EngineError('BAD_REQUEST', 'the output must be a new file, not the original');
  return ['-v', 'error', '-n', '-protocol_whitelist', 'file', '-i', from, '-vn', '-af', filter, '-ar', '48000', '-c:a', 'pcm_s16le', to];
};
