// Argument arrays for Remotion's ffmpeg (`remotion ffmpeg …`), never a shell string. Each writes a new derived file;
// `-n` refuses to overwrite, so an original can never be replaced. That ffmpeg has few filters (no fps or pad),
// so the frame rate is set with -r.
import path from 'node:path';
import {EngineError} from '../schema.mjs';

const paths = (input, output) => {
  const from = path.resolve(input), to = path.resolve(output);
  if (from === to) throw new EngineError('BAD_REQUEST', 'the output must be a new file, not the original');
  return [from, to];
};
const whole = (n, min, max, name) => {
  if (!Number.isInteger(n) || n < min || n > max) throw new EngineError('BAD_REQUEST', `${name} must be a whole number from ${min} to ${max}`);
  return n;
};
const base = (from) => ['-v', 'error', '-n', '-protocol_whitelist', 'file', '-i', from];

const h264 = (input, output, {height, fps, crf, preset}) => {
  const [from, to] = paths(input, output);
  return [...base(from), '-map', '0:v:0', '-map', '0:a:0?',
    // Never enlarge; keep both sides even for the encoder.
    '-vf', `scale=-2:'trunc(min(${whole(height, 144, 4320, 'height')},ih)/2)*2'`, '-r', String(whole(fps, 1, 120, 'fps')),
    '-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '48000', '-b:a', '192k', '-movflags', '+faststart', to];
};

/** A small copy for responsive editing. */
export const proxyArgs = (input, output, {height = 540, fps = 30} = {}) => h264(input, output, {height, fps, crf: 28, preset: 'veryfast'});
/** Constant frame rate H.264/AAC, for variable-rate phone footage or codecs a browser cannot play. */
export const normalizeArgs = (input, output, {height = 2160, fps = 30} = {}) => h264(input, output, {height, fps, crf: 18, preset: 'medium'});
/** The sound of a clip as 48 kHz WAV, for transcription or its own track. */
export const extractAudioArgs = (input, output) => {
  const [from, to] = paths(input, output);
  return [...base(from), '-map', '0:a:0', '-vn', '-c:a', 'pcm_s16le', '-ar', '48000', to];
};
