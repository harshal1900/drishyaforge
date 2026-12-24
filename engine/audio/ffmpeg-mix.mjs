// The one mixing core: turns a mix plan (plan.mjs for timeline projects, soundtrack-plan.mjs for episodes) into
// ffmpeg arguments, one gain curve per sound, so loops keep their fades and ducking. It only builds arguments.
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {curveExpression, maxExpression} from './curves.mjs';
import {BUNDLED_FILTERS, loudnormFilter, processingChain} from './filters.mjs';
import {planMix} from './plan.mjs';

const REQUIRED = ['aformat', 'aresample', 'atrim', 'asetpts', 'adelay', 'apad', 'amix', 'volume'];
const n = (v) => String(Math.round(v * 1e6) / 1e6);
// More inputs than these are mixed in batches first: paths cannot be moved into a file the way a filter graph can.
export const MAX_INPUTS = 64;
export const MAX_INPUT_CHARS = 20_000;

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
  if (track.curve) return curveExpression(track.curve, track.start);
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
  const near = (track.duck && depth ? (track.kind === 'source' ? plan.narration : plan.speech) : [])
    .filter(([a, b]) => b + plan.release > track.start && a - plan.attack < track.end);
  const dips = near.map(([a, b]) => `min(${ramp(a - plan.attack, a)},1-${ramp(b, b + plan.release)})`);
  // Spans further apart than one release plus one attack never overlap, so their ramps can simply be added.
  const apart = near.every(([a], i) => !i || a - near[i - 1][1] >= plan.attack + plan.release);
  if (near.length) parts.push(`pow(10,${n(depth / 20)}*${apart ? `min(1,${dips.join('+')})` : maxExpression(dips)})`);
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
 * `files` maps asset id to a local file. Returns {args, steps, filter, inputs, loudness, warnings}; `args` writes a
 * new 48 kHz stereo WAV. `steps` is empty unless there are very many inputs: then run each step first (runMix in
 * ffmpeg-command.mjs does). `measured` is a first loudnorm pass; without it `normalize` uses one pass.
 */
export const ffmpegMixArgs = (plan, files, output, {filters = BUNDLED_FILTERS, stem, normalize = false, measured} = {}) => {
  const missing = REQUIRED.filter((f) => !filters.includes(f));
  if (missing.length) throw new EngineError('UNSUPPORTED', `this ffmpeg cannot mix: it lacks ${missing.join(', ')}`);
  const tracks = plan.tracks.filter((t) => (!stem || t.kind === stem || t.id === stem) && t.end > t.start);
  const warnings = [...plan.warnings];
  const out = path.resolve(output);
  const inputs = [], chains = [], opened = [];
  for (const [i, track] of tracks.entries()) {
    const file = files[track.assetId];
    if (!file) throw new EngineError('BAD_REQUEST', `no file for the sound "${track.id}"`);
    const from = path.resolve(file);
    if (from === out) throw new EngineError('BAD_REQUEST', 'the output must be a new file, not an original');
    const speed = track.speed ?? 1;
    if (speed !== 1 && !filters.includes('atempo')) throw new EngineError('UNSUPPORTED', `this ffmpeg has no "atempo" filter, so "${track.id}" cannot change speed without changing pitch`);
    const input = [...(track.loop ? ['-stream_loop', '-1'] : []), '-protocol_whitelist', 'file', '-i', from];
    inputs.push(...input);
    const ms = Math.round(track.start * 1000);
    // Clean-up is asked for by kind (mix.processing.narration) or for one track by its id.
    const {chain: processing, skipped} = processingChain(plan.processing?.[track.id] ?? plan.processing?.[track.kind], {filters});
    for (const name of skipped) warnings.push(`"${track.id}" was mixed without "${name}": this ffmpeg has no such filter`);
    const chain = [
      `atrim=start=${n(track.in ?? 0)}:duration=${n((track.end - track.start) * speed)}`, 'asetpts=PTS-STARTPTS', ...tempo(speed),
      'aresample=48000', 'aformat=sample_fmts=fltp:channel_layouts=stereo', ...processing, `volume='${gainExpression(plan, track)}':eval=frame`,
      `adelay=${ms}|${ms}`, 'apad', `atrim=duration=${n(plan.duration)}`,
    ].join(',');
    opened.push({input, chain, size: input.reduce((sum, a) => sum + a.length + 3, 0)});
    chains.push(`[${i}:a]${chain}[a${i}]`);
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
  const command = (given, graph, codec, to, overwrite = '-n') => ['-v', 'error', overwrite, ...given, '-filter_complex', graph, '-map', '[out]',
    '-t', n(plan.duration), '-ar', '48000', '-ac', '2', '-c:a', codec, to];
  const labels = (count) => Array.from({length: count}, (_, i) => `[a${i}]`).join('');

  const batches = [];
  let size = 0;
  for (const one of opened) {
    if (!batches.length || batches.at(-1).length >= MAX_INPUTS || size + one.size > MAX_INPUT_CHARS) { batches.push([]); size = 0; }
    batches.at(-1).push(one);
    size += one.size;
  }
  let steps = [], args;
  if (batches.length > 1) {
    // Each batch is kept as the average of its sounds, so it cannot clip, and multiplied back in the last mix.
    steps = batches.map((batch, b) => {
      const output = `${out}.batch${b}.wav`;
      const graph = [...batch.map((one, i) => `[${i}:a]${one.chain}[a${i}]`), `${labels(batch.length)}amix=inputs=${batch.length}:duration=longest[out]`].join(';');
      return {output, args: command(batch.flatMap((one) => one.input), graph, 'pcm_s24le', output, '-y')};
    });
    const graph = [...batches.map((batch, b) => `[${b}:a]aformat=sample_fmts=fltp,volume=${batch.length}[a${b}]`),
      `${labels(batches.length)}${[`amix=inputs=${batches.length}:duration=longest`, `volume=${batches.length}`, ...tail.slice(2)].join(',')}[out]`].join(';');
    args = command(steps.flatMap((s) => ['-protocol_whitelist', 'file', '-i', s.output]), graph, 'pcm_s16le', out);
  } else args = command(inputs, filter, 'pcm_s16le', out);
  return {
    sources: tracks.map((t) => ({assetId: t.assetId, loop: !!t.loop})),
    args, steps,
    filter, inputs: tracks.map((t) => t.id), loudness, warnings: [...new Set(warnings)],
  };
};

/** The document's whole soundtrack, ready for an injected ffmpeg runner. */
export const mixDocumentArgs = (doc, files, output, options) => ffmpegMixArgs(planMix(doc), files, output, options);
