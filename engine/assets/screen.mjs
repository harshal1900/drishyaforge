// Screening backend for the fail-closed file check in store.mjs, using ClamAV's `clamscan` when the person
// already has it. Nothing is installed or downloaded, and signatures are not updated. Set DRISHYAFORGE_SCAN:
//   off (default)  no check          clamav  check when clamscan is found
//   strict         refuse every import unless clamscan checks it and reports it clean
// Imports on behalf of remote clients are always strict.
// Options and exit codes are written from memory of ClamAV's manual, UNVERIFIED against an installed copy.
import {execFile} from 'node:child_process';
import {accessSync, constants, statSync} from 'node:fs';
import path from 'node:path';

const MAX_MB = 2000; // ClamAV does not scan beyond about 2 GB, so larger files are never called clean

const runnable = (file) => { try { accessSync(file, constants.X_OK); return statSync(file).isFile(); } catch { return false; } };

/** DRISHYAFORGE_CLAMSCAN (an absolute path) or the first `clamscan` on PATH; null when there is none. */
export const findClamscan = (env = process.env, {platform = process.platform} = {}) => {
  const named = env.DRISHYAFORGE_CLAMSCAN;
  if (named) return path.isAbsolute(named) && runnable(named) ? named : null;
  return String(env.PATH ?? '').split(path.delimiter).filter((d) => path.isAbsolute(d)).map((d) => path.join(d, platform === 'win32' ? 'clamscan.exe' : 'clamscan')).find(runnable) ?? null;
};

export const clamavScan = ({binary, run = execFile, timeoutMs = 10 * 60_000}) => async (file) => {
  if (statSync(file).size > MAX_MB * 1024 ** 2) return {allowed: false, reason: `the file is over ${MAX_MB} MB, which the scanner cannot check`};
  const args = ['--no-summary', '--infected', `--max-filesize=${MAX_MB}M`, `--max-scansize=${MAX_MB}M`, '--alert-exceeds-max=yes', path.resolve(file)];
  const status = await new Promise((resolve) => run(binary, args, {timeout: timeoutMs, maxBuffer: 1024 ** 2}, (error) => resolve(error ? error.code : 0)));
  if (status === 0) return {allowed: true};
  if (status === 1) return {allowed: false, reason: 'the malware scanner flagged the file or could not check all of it'};
  throw new Error(`clamscan did not finish (${status ?? 'stopped'})`);
};

/** Turns on the required scan of an engine that will take uploads from remote clients, or refuses to serve it. */
export const requireScanning = (engine) => {
  if (typeof engine?.requireScanning !== 'function') throw new Error('this engine cannot require a scan of uploads; refusing to serve it to remote clients');
  engine.requireScanning();
};

/** {scan?, report}. `report` says what will really happen to an imported file. */
export const screeningFromEnv = (env = process.env, {run, remote = false} = {}) => {
  const asked = String(env.DRISHYAFORGE_SCAN ?? '').trim().toLowerCase() || 'off';
  // A mistyped mode must not quietly turn checking off.
  // Files from remote clients are never accepted unchecked, whatever the setting says.
  const mode = !remote && ['off', 'clamav', 'strict'].includes(asked) ? asked : 'strict';
  const binary = mode === 'off' ? null : findClamscan(env);
  const report = {
    mode, scanner: binary ? 'clamav' : null, available: !!binary,
    note: binary ? 'imports are checked with clamscan; how current its signatures are is not checked'
      : mode === 'strict' ? 'no scanner was found, so every import is refused' : 'imports are not scanned',
  };
  if (binary) return {scan: clamavScan({binary, run}), report};
  if (mode !== 'strict') return {report};
  return {scan: async () => ({allowed: false, reason: remote ? 'remote imports need a malware scanner and none was found' : 'strict screening is on and no scanner was found'}), report};
};
