// The person's own full ffmpeg, for filters the bundled one does not have (LUTs, motion analysis). Named by
// DRISHYAFORGE_FFMPEG; nothing is searched for, installed or downloaded. Arguments only, never a shell string.
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {detectFilters} from '../audio/ffmpeg-mix.mjs';
import {EngineError} from '../schema.mjs';

const runBinary = (bin, args, {signal, timeoutMs = 1_800_000} = {}) => new Promise((resolve, reject) => {
  const child = spawn(bin, args, {stdio: ['ignore', 'pipe', 'pipe'], signal});
  // Timed here: spawn's own timer is not cleared when the program fails to start, and would hold the process open.
  const timer = setTimeout(() => child.kill(), timeoutMs);
  child.on('error', () => clearTimeout(timer)).on('close', () => clearTimeout(timer));
  let stdout = '', log = '';
  child.stdout.on('data', (d) => { if (stdout.length < 1_000_000) stdout += d; });
  child.stderr.on('data', (d) => { log = (log + d).slice(-500); });
  child.on('error', (error) => reject(signal?.aborted ? error : new EngineError('TOOL_FAILED', `ffmpeg could not be started (${error.code})`)));
  child.on('close', (code) => (code === 0 ? resolve({stdout}) : reject(new EngineError('TOOL_FAILED', `ffmpeg stopped: ${log.trim() || code}`))));
});

/** `{run, filters}` for a tool that has every filter in `needed`, or a refusal that says what to set up. */
export const fullFfmpeg = async (needed, {given, env = process.env} = {}) => {
  let tool = given;
  const bin = env.DRISHYAFORGE_FFMPEG;
  if (!tool && bin && existsSync(bin)) {
    const run = (args, options) => runBinary(bin, args, options);
    tool = {run, filters: (await detectFilters(run)).filters};
  }
  const missing = needed.filter((name) => !tool?.filters?.includes(name));
  if (missing.length) throw new EngineError('UNSUPPORTED', `this needs the ffmpeg filter "${missing.join(', ')}", which the bundled build lacks; point DRISHYAFORGE_FFMPEG at a full ffmpeg you installed`);
  return tool;
};

/** A path inside a filter graph: escaped once for the option value and again for the graph. */
export const filterPath = (file) => String(file).replaceAll('\\', '/').replace(/[\\':]/g, '\\$&').replace(/[\\'[\],;]/g, '\\$&');
