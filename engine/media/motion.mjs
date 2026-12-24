// Camera motion of a clip from the deshake filter's log, through the person's full ffmpeg. Its picture output is
// thrown away; only the measured movement per frame is used.
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {filterPath, fullFfmpeg} from './system-ffmpeg.mjs';

/** Rows of "Ori x, Avg x, Fin x, Ori y, ..." in pixels, to [{t, dx, dy}] in fractions of the frame. */
export const parseDeshakeLog = (text, {fps, width, height}) => String(text).split(/\r?\n/)
  .map((line) => line.split(',').map((v) => Number(v.trim())))
  .filter((row) => row.length >= 6 && row.every((v, i) => i >= 6 || Number.isFinite(v)))
  .map((row, i) => ({t: Math.round(((i + 1) / fps) * 10000) / 10000, dx: row[0] / width, dy: row[3] / height}));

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
