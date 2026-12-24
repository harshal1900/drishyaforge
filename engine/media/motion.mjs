// Camera movement of a clip from the deshake filter's log, through the person's full ffmpeg. Its picture output is
// thrown away; only the measured movement per frame is used. Translation only: deshake's angle discards rotation in one
// direction (vf_deshake.c), so rotation is corrected by the "stabilize" derivation (vidstab.mjs) instead.
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {filterPath, fullFfmpeg} from './system-ffmpeg.mjs';

/**
 * Rows of "Ori x, Avg x, Fin x, Ori y, Avg y, Fin y, Ori angle, ...", one per frame, to [{t, dx, dy}]: how far the
 * picture moved since the previous frame, as fractions of the frame. From vf_deshake.c: "Ori" is the block vector from
 * the current frame back to the previous one, so the picture moved the other way; and when an angle was found, a
 * rotation term computed about the middle of the frame has been added to it, which is taken out again here.
 */
export const parseDeshakeLog = (text, {fps, width, height}) => String(text).split(/\r?\n/)
  .map((line) => line.split(',').map((v) => Number(v.trim())))
  .filter((row) => row.length >= 6 && row.every((v, i) => i >= 6 || Number.isFinite(v)))
  .map((row, i) => {
    const a = Number.isFinite(row[6]) ? row[6] : 0, px = -width / 2, py = -height / 2;
    const x = row[0] - ((Math.cos(a) - 1) * px - Math.sin(a) * py);
    const y = row[3] - (Math.sin(a) * px + (Math.cos(a) - 1) * py);
    return {t: Math.round((i / fps) * 10000) / 10000, dx: (0 - x) / width, dy: (0 - y) / height};
  });

export const analyseMotion = async ({file, fps, width, height, given, env, signal}) => {
  if (![fps, width, height].every((v) => v > 0)) throw new EngineError('UNSUPPORTED', 'the clip\'s size and frame rate were not recorded at import; supply the motion instead');
  const tool = await fullFfmpeg(['deshake'], {given, env});
  const dir = mkdtempSync(path.join(tmpdir(), 'df-motion-'));
  try {
    const log = path.join(dir, 'motion.log');
    await tool.run(['-v', 'error', '-protocol_whitelist', 'file', '-i', path.resolve(file), '-an', '-vf', `deshake=filename=${filterPath(log)}`, '-f', 'null', '-'], {signal});
    let text = '';
    try { text = readFileSync(log, 'utf8'); } catch { /* reported below */ }
    const motion = parseDeshakeLog(text, {fps, width, height});
    if (!motion.length) throw new EngineError('TOOL_FAILED', 'the analysis measured no motion');
    return motion;
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
};
