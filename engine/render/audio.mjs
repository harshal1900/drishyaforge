// Brings the mixed sound to the document's loudness target with FFmpeg's two-pass loudnorm.
import {renameSync} from 'node:fs';

export const measureArgs = (file, {targetLufs, truePeakDb}) =>
  ['-hide_banner', '-i', file, '-af', `loudnorm=I=${targetLufs}:TP=${truePeakDb}:LRA=11:print_format=json`, '-f', 'null', '-'];

/** The measurement loudnorm prints at the end of its log; null when there is nothing to measure. */
export const parseLoudness = (log) => {
  const from = log.lastIndexOf('{'), to = log.lastIndexOf('}');
  if (from < 0 || to < from) return null;
  try {
    const data = JSON.parse(log.slice(from, to + 1));
    const values = ['input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset'].map((k) => Number(data[k]));
    if (!values.every(Number.isFinite)) return null; // silence reads as -inf
    const [i, tp, lra, thresh, offset] = values;
    return {i, tp, lra, thresh, offset};
  } catch {
    return null;
  }
};

export const applyArgs = (input, output, {targetLufs, truePeakDb}, m) => ['-v', 'error', '-y', '-i', input, '-af',
  `loudnorm=I=${targetLufs}:TP=${truePeakDb}:LRA=11:measured_I=${m.i}:measured_TP=${m.tp}:measured_LRA=${m.lra}:measured_thresh=${m.thresh}:offset=${m.offset}:linear=true`,
  '-ar', '48000', '-c:a', 'pcm_s16le', output];

export const normalize = async (file, mix = {}, ffmpeg, signal) => {
  const target = {targetLufs: mix.targetLufs ?? -16, truePeakDb: mix.truePeakDb ?? -1};
  if (!(target.targetLufs >= -70 && target.targetLufs <= -5 && target.truePeakDb >= -9 && target.truePeakDb <= 0)) return {file, loudness: {normalized: false, reason: 'target out of range'}};
  const measured = parseLoudness((await ffmpeg(measureArgs(file, target), {signal})).stderr ?? '');
  if (!measured) return {file, loudness: {normalized: false, reason: 'silent or unmeasurable'}};
  const output = file.replace(/\.wav$/, '.loud.wav');
  await ffmpeg(applyArgs(file, `${output}.partial.wav`, target, measured), {signal});
  renameSync(`${output}.partial.wav`, output);
  return {file: output, loudness: {normalized: true, ...target, inputLufs: measured.i}};
};
