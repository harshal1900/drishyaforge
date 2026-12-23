// Stream copy joins segments correctly only when their picture streams agree. This says when they do not, and how to
// re-encode them instead. Cached segments can come from another FFmpeg run or a damaged file.
import path from 'node:path';

const SAME = ['codec_name', 'profile', 'width', 'height', 'pix_fmt', 'r_frame_rate', 'time_base', 'sample_aspect_ratio'];

/** Why these files cannot be stream-copied into one, or null. `probe(file, {signal})` answers ffprobe's JSON. */
export const copyProblem = async (files, probe, {signal} = {}) => {
  let first;
  for (const file of files) {
    let picture;
    try { picture = (await probe(file, {signal})).streams?.find((s) => s.codec_type === 'video'); } catch (error) {
      if (signal?.aborted) throw error;
    }
    if (!picture) return `${path.basename(file)} could not be checked`;
    first ??= picture;
    const differs = SAME.filter((key) => picture[key] !== first[key]);
    if (differs.length) return `${path.basename(file)} differs in ${differs.join(', ')}`;
  }
  return null;
};

export const COPY_VIDEO = ['-c:v', 'copy'];
/** One size, rate and pixel format for every segment. */
export const reencodeVideo = ({width, height, fps, crf}) =>
  ['-vf', `scale=${width}:${height},setsar=1`, '-r', String(fps), '-c:v', 'libx264', '-crf', String(crf), '-pix_fmt', 'yuv420p'];
