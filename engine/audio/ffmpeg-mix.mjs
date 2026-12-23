// Turns a mix plan (plan.mjs) into ffmpeg arguments, with the rules of scripts/lib/mix.mjs: one gain curve per
// sound on the video's clock, so loops keep their fades and ducking. It only builds arguments; nothing runs here.
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {BUNDLED_FILTERS, loudnormFilter, processingChain} from './filters.mjs';
import {planMix} from './plan.mjs';

const REQUIRED = ['aformat', 'aresample', 'atrim', 'asetpts', 'adelay', 'apad', 'amix', 'volume'];
const n = (v) => String(Math.round(v * 1e6) / 1e6);

/** Filter names from `ffmpeg -hide_banner -filters`. */
export const parseFilterList = (text) => [...String(text).matchAll(/^\s*[TSC.|]{2,3}\s+(\w+)\s+[AVN|]+->[AVN|]+/gm)].map((m) => m[1]);

/** `run(args)` resolves to {stdout}. If the list cannot be read, only the bundled build's filters are assumed. */
export const detectFilters = async (run) => {
  try {
    const found = parseFilterList((await run(['-hide_banner', '-filters'])).stdout);
    if (found.length) return {filters: found, detected: true};
  } catch { /* fall through to the assumption, which is reported */ }
  return {filters: BUNDLED_FILTERS, detected: false, warning: 'the ffmpeg filter list could not be read; only the bundled filters are assumed'};
};

const ramp = (from, to) => (to <= from ? `gte(T,${n(to)})` : `clip((T-${n(from)})/${n(to - from)},0,1)`);

/** trackGain() as an ffmpeg expression of the sound's own time `t`. */
export const gainExpression = (plan, track) => {
  const T = `(t+${n(track.start)})`;
  const parts = [n(10 ** (track.gainDb / 20))];
  const cut = track.end - (track.tailOut ?? 0);
  if (track.fadeIn) parts.push(ramp(track.start, track.start + track.fadeIn));
  if (track.fadeOut) {
    const fall = `(1-${ramp(cut - track.fadeOut, cut)})`;
    parts.push(track.tailOut ? `if(gt(T,${n(cut)}),1,${fall})` : fall);
  }
  if (track.riseIn) parts.push(`sin(PI/2*${ramp(track.start, track.start + track.riseIn)})`);
  if (track.tailOut) parts.push(`cos(PI/2*${ramp(cut, track.end)})`);
  const depth = track.duckDb ?? plan.duckDb;
  // Spans are merged further apart than one release plus one attack, so their ramps can simply be added.
  const near = (track.duck && depth ? (track.kind === 'source' ? plan.narration : plan.speech) : [])
    .filter(([a, b]) => b + plan.release > track.start && a - plan.attack < track.end)
    .map(([a, b]) => `min(${ramp(a - plan.attack, a)},1-${ramp(b, b + plan.release)})`);
  if (near.length) parts.push(`pow(10,${n(depth / 20)}*min(1,${near.join('+')}))`);
  return parts.join('*').replace(/\bT\b/g, T);
};

// atempo takes 0.5 to 2 at a time.
const tempo = (speed) => {
  const steps = [];
  let left = speed;
  while (left > 2) { steps.push('atempo=2'); left /= 2; }
  while (left < 0.5) { steps.push('atempo=0.5'); left /= 0.5; }
  if (Math.abs(left - 1) > 1e-6) steps.push(`atempo=${n(left)}`);
  return steps;
};

/** A stem is a kind ("music", "narration"...) or one track's id. It keeps the full mix's gains and ducking. */
export const stemNames = (plan) => [...new Set([...plan.tracks.map((t) => t.kind), ...plan.tracks.filter((t) => t.stem).map((t) => t.id)])];

/**
 * `files` maps asset id to a local file. Returns {args, filter, inputs, loudness, warnings}; `args` writes a
 * new 48 kHz stereo WAV. `measured` is a first loudnorm pass; without it `normalize` uses one pass.
 */
export const ffmpegMixArgs = (plan, files, output, {filters = BUNDLED_FILTERS, stem, normalize = false, measured} = {}) => {
  const missing = REQUIRED.filter((f) => !filters.includes(f));
  if (missing.length) throw new EngineError('UNSUPPORTED', `this ffmpeg cannot mix: it lacks ${missing.join(', ')}`);
  const tracks = plan.tracks.filter((t) => (!stem || t.kind === stem || t.id === stem) && t.end > t.start);
  const warnings = [...plan.warnings];
  const out = path.resolve(output);
  const inputs = [], chains = [];
  for (const [i, track] of tracks.entries()) {
    const file = files[track.assetId];
    if (!file) throw new EngineError('BAD_REQUEST', `no file for the sound "${track.id}"`);
    const from = path.resolve(file);
    if (from === out) throw new EngineError('BAD_REQUEST', 'the output must be a new file, not an original');
    const speed = track.speed ?? 1;
    if (speed !== 1 && !filters.includes('atempo')) throw new EngineError('UNSUPPORTED', `this ffmpeg has no "atempo" filter, so "${track.id}" cannot change speed without changing pitch`);
    inputs.push(...(track.loop ? ['-stream_loop', '-1'] : []), '-protocol_whitelist', 'file', '-i', from);
    const ms = Math.round(track.start * 1000);
    // Clean-up is asked for by kind (mix.processing.narration) or for one track by its id.
    const {chain: processing, skipped} = processingChain(plan.processing?.[track.id] ?? plan.processing?.[track.kind], {filters});
    for (const name of skipped) warnings.push(`"${track.id}" was mixed without "${name}": this ffmpeg has no such filter`);
    chains.push(`[${i}:a]${[
      `atrim=start=${n(track.in ?? 0)}:duration=${n((track.end - track.start) * speed)}`, 'asetpts=PTS-STARTPTS', ...tempo(speed),
      'aresample=48000', 'aformat=sample_fmts=fltp:channel_layouts=stereo', ...processing, `volume='${gainExpression(plan, track)}':eval=frame`,
      `adelay=${ms}|${ms}`, 'apad', `atrim=duration=${n(plan.duration)}`,
    ].join(',')}[a${i}]`);
  }
  let tail = [];
  if (!tracks.length) {
    if (!filters.includes('anullsrc')) throw new EngineError('UNSUPPORTED', 'this ffmpeg has no "anullsrc" filter to write silence');
    chains.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${n(plan.duration)}[out]`);
  } else {
    // amix divides by the number of inputs; all run the whole length, so multiplying back is exact on every version.
    tail = [`amix=inputs=${tracks.length}:duration=longest`, `volume=${tracks.length}`];
  }
  let loudness = {normalized: false, reason: stem ? 'stems are left uncorrected' : 'not requested'};
  if (normalize && !stem && tracks.length) {
    if (filters.includes('loudnorm')) {
      tail.push(loudnormFilter(plan, measured), 'aresample=48000');
      loudness = {normalized: true, passes: measured ? 2 : 1, targetLufs: plan.targetLufs, truePeakDb: plan.truePeakDb};
    } else {
      loudness = {normalized: false, reason: 'this ffmpeg has no loudnorm filter'};
      warnings.push('loudness was not corrected: this ffmpeg has no loudnorm filter');
    }
  }
  if (tail.length) chains.push(`${tracks.map((_, i) => `[a${i}]`).join('')}${tail.join(',')}[out]`);
  const filter = chains.join(';');
  return {
    sources: tracks.map((t) => ({assetId: t.assetId, loop: !!t.loop})),
    args: ['-v', 'error', '-n', ...inputs, '-filter_complex', filter, '-map', '[out]', '-t', n(plan.duration), '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', out],
    filter, inputs: tracks.map((t) => t.id), loudness, warnings: [...new Set(warnings)],
  };
};

/** The document's whole soundtrack, ready for an injected ffmpeg runner. */
export const mixDocumentArgs = (doc, files, output, options) => ffmpegMixArgs(planMix(doc), files, output, options);
