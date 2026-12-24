// Is the process that made a file or a record still the one holding it? A process id is handed out again after its
// owner exits, so a live id is not enough: a process that started after the record was last written did not write it.
// Assumes the processes sharing a projects folder can see each other's ids (one machine, one container).
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {hostname} from 'node:os';

/** Start times are only asked for once a record is this old; an id is not reused that quickly. */
export const YOUNG_MS = 30_000;
/** A record written on a machine with another name cannot be checked, so it is believed for this long. */
export const FOREIGN_MS = 24 * 3600 * 1000;
const SLACK_MS = 5000;

export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };

const read = {
  linux: (pid) => {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    // Field 22 is the start time in ticks (100 a second) since boot; the name before it may hold spaces.
    const ticks = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]);
    const boot = Number(/^btime (\d+)$/m.exec(readFileSync('/proc/stat', 'utf8'))?.[1]);
    return boot * 1000 + ticks * 10;
  },
  win32: (pid) => Date.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid}).StartTime.ToUniversalTime().ToString('o')`],
    {encoding: 'utf8', timeout: 10_000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']}).trim()),
  other: (pid) => Date.parse(`${execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], {encoding: 'utf8', timeout: 5000, env: {...process.env, LC_ALL: 'C', TZ: 'UTC'}, stdio: ['ignore', 'pipe', 'ignore']}).trim()} UTC`),
};

const known = new Map();
/** When a running process started, in epoch milliseconds, or null where the system does not say. */
export const startedAt = (pid) => {
  if (pid === process.pid) return Date.now() - process.uptime() * 1000;
  const found = known.get(pid);
  if (found && Date.now() - found.asked < YOUNG_MS) return found.at;
  let at = null;
  try { const value = (read[process.platform] ?? read.other)(Number(pid)); if (value > 0) at = value; } catch { /* unknown */ }
  known.set(pid, {at, asked: Date.now()});
  return at;
};

/** `since` is when the record was last written. An unknown start time counts as the owner still running. */
export const ownedBy = (pid, since, {host, now = Date.now(), started = startedAt} = {}) => {
  if (host && host !== hostname()) return now - since < FOREIGN_MS;
  if (!alive(pid)) return false;
  if (pid !== process.pid && now - since < YOUNG_MS) return true;
  const at = started(pid);
  return at === null || at <= since + SLACK_MS;
};

/** The later of a file's write and change times: a copy may keep the old write time of what it copied. */
export const writtenAt = (stat) => Math.max(stat.mtimeMs, stat.ctimeMs);
