// The whole timeline's sound as FFmpeg work for a renderer: one mix, and stems when asked. Nothing runs here.
// Each output is named by what it is made from, so an unchanged mix or stem is found again and not remade.
import {createHash} from 'node:crypto';
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {ffmpegMixArgs} from './ffmpeg-mix.mjs';
import {planMix} from './plan.mjs';

export const MIX_VERSION = 1;
const STEM_KINDS = ['source', 'narration', 'voice', 'music', 'ambience', 'sfx'];

/**
 * The filter graph already holds every gain, time, ducking span, clean-up and loudness setting that changes the
 * result, and no others; with the bytes of each input it is the whole dependency list. `identity` can name the
 * ffmpeg build.
 */
export const mixKey = ({filter, sources}, hashes, identity = '') => createHash('sha256').update(JSON.stringify([MIX_VERSION, identity, filter,
  sources.map(({assetId, loop}) => {
    if (typeof hashes?.[assetId] !== 'string') throw new EngineError('BAD_REQUEST', `no content hash for the sound "${assetId}"`);
    return [hashes[assetId], loop];
  })])).digest('hex').slice(0, 32);

// Run each of `mix` and `stems` with runMix (ffmpeg-command.mjs), which keeps the command lines short enough.
/**
 * `doc` is the narrated, laid-out render copy; `files` and `hashes` map asset id to a local file and its content
 * hash. Returns {plan, mix, stems, warnings}. `mix` and each stem are {name, key, output, args, loudness}: run
 * ffmpeg with `args` unless `output` exists (to write atomically, replace the last argument). The mix is left
 * uncorrected unless `normalize`, so that a two-pass loudness step can follow it; stems are never corrected.
 */
export const planRenderAudio = (doc, {files, hashes, outputDir, filters, stems = !!doc.brief.export?.stems, normalize = false, measured, identity} = {}) => {
  if (!files || typeof outputDir !== 'string') throw new EngineError('BAD_REQUEST', 'planning the sound needs files, hashes and outputDir');
  const plan = planMix(doc);
  const warnings = new Set();
  const make = (name, stem) => {
    const built = ffmpegMixArgs(plan, files, path.join(outputDir, `${name}.wav`), {filters, stem, normalize: normalize && !stem, measured});
    built.warnings.forEach((w) => warnings.add(w));
    const key = mixKey(built, hashes, identity);
    const output = path.resolve(outputDir, `${name}-${key}.wav`);
    return {name: stem ?? name, key, output, args: [...built.args.slice(0, -1), output], steps: built.steps, loudness: built.loudness};
  };
  const mix = make('mix');
  const present = stems ? STEM_KINDS.filter((kind) => plan.tracks.some((t) => t.kind === kind && t.end > t.start)) : [];
  const made = present.map((kind) => make(`stem-${kind}`, kind));
  // A track marked `stem` also gets a file of its own.
  if (stems) made.push(...plan.tracks.filter((t) => t.stem && t.end > t.start).map((t) => ({...make(`stem-track-${t.id}`, t.id), name: `track-${t.id}`})));
  return {plan, mix, stems: made, warnings: [...warnings]};
};
