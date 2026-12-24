// Two-pass stabilisation that corrects translation and rotation, with libvidstab in the person's own ffmpeg. The first
// pass writes the measured camera movement to a file; the second moves, turns and slightly enlarges each frame.
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {filterPath} from './system-ffmpeg.mjs';

export const VIDSTAB_FILTERS = ['vidstabdetect', 'vidstabtransform'];

const whole = (value, min, max, name) => {
  if (!Number.isInteger(value) || value < min || value > max) throw new EngineError('BAD_REQUEST', `${name} must be a whole number from ${min} to ${max}`);
  return value;
};

/**
 * `shakiness` 1 to 10 says how shaky the clip is; `smoothing` is the number of frames on each side the camera path is
 * averaged over (30 is about one second each way at 30 fps). Returns the two argument lists, run in order.
 */
export const stabiliseArgs = (input, output, transforms, {shakiness = 5, smoothing = 15} = {}) => {
  const from = path.resolve(input), to = path.resolve(output);
  if (from === to) throw new EngineError('BAD_REQUEST', 'the output must be a new file, not the original');
  const file = filterPath(transforms);
  const read = ['-v', 'error', '-n', '-protocol_whitelist', 'file', '-i', from];
  return [
    [...read, '-map', '0:v:0', '-vf', `vidstabdetect=result=${file}:shakiness=${whole(shakiness, 1, 10, 'shakiness')}:accuracy=15`, '-f', 'null', '-'],
    // optzoom=1: one fixed enlargement, just enough that no border shows.
    [...read, '-map', '0:v:0', '-map', '0:a:0?', '-vf', `vidstabtransform=input=${file}:smoothing=${whole(smoothing, 1, 300, 'smoothing')}:optzoom=1:interpol=bicubic`,
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', to],
  ];
};
