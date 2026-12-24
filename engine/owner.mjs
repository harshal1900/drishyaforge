// Is the process that made a file or a record still the one holding it? A process id is handed out again after its
// owner exits, so a live id is not enough: a process that started after the record was last written did not write it.
// An id also means nothing outside the machine and process namespace it was given in, so whatever an owner writes
// carries its place. An owner elsewhere cannot be asked: it is believed until what it wrote has long been left alone.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, readlinkSync, utimesSync} from 'node:fs';
import {hostname, tmpdir} from 'node:os';
import path from 'node:path';

/** Start times are only asked for once a record is this old; an id is not reused that quickly. */
export const YOUNG_MS = 30_000;
/** How long a job or a file of an owner elsewhere is believed after its last write. */
export const FOREIGN_MS = 24 * 3600 * 1000;
/** Locks and reservations are touched while held (beat), so one from elsewhere that falls silent this long is left over. */
export const QUIET_MS = 10 * 60_000;
export const BEAT_MS = 30_000;
const SLACK_MS = 5000;

const system = (read) => { try { return read().trim(); } catch { return ''; } };
/** This machine and process namespace: containers sharing a host name still differ in namespace. */
export const PLACE = createHash('sha256').update([hostname(),
  system(() => readFileSync('/etc/machine-id', 'utf8')),
  system(() => readlinkSync('/proc/self/ns/pid'))].join('\0')).digest('hex').slice(0, 8);
/** What names of work in progress carry. */
export const TAG = `${process.pid}_${PLACE}`;
/** Matches a tag, or a bare process id: group 1 is the id, group 2 the place. */
export const OWNER = String.raw`(\d+)(?:_([0-9a-f]{8}))?`;
export const elsewhere = (place) => !!place && place !== PLACE;
/** For mkdtemp in the system's temporary folder, so what a killed process left there can be told apart. */
export const tempPrefix = (kind) => path.join(tmpdir(), `df-${kind}-${TAG}-`);

/** Keeps a held lock or reservation from looking left over. Answers the function that stops. */
export const beat = (file, ms = BEAT_MS) => {
  const timer = setInterval(() => { try { const at = new Date(); utimesSync(file, at, at); } catch { /* released */ } }, ms);
  timer.unref();
  return () => clearInterval(timer);
};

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
// Taken once: uptime does not advance while some systems sleep, which would make this process look newer than its own records.
const STARTED = Date.now() - process.uptime() * 1000;
/** When a running process started, in epoch milliseconds, or null where the system does not say. */
export const startedAt = (pid) => {
  if (pid === process.pid) return STARTED;
  const found = known.get(pid);
  if (found && Date.now() - found.asked < YOUNG_MS) return found.at;
  let at = null;
  try { const value = (read[process.platform] ?? read.other)(Number(pid)); if (value > 0) at = value; } catch { /* unknown */ }
  known.set(pid, {at, asked: Date.now()});
  return at;
};

/** `since` is when the record was last written. An unknown start time counts as the owner still running. */
export const ownedBy = (pid, since, {place, now = Date.now(), started = startedAt, foreignMs = FOREIGN_MS} = {}) => {
  if (elsewhere(place)) return now - since < foreignMs;
  if (!alive(pid)) return false;
  if (pid !== process.pid && now - since < YOUNG_MS) return true;
  const at = started(pid);
  return at === null || at <= since + SLACK_MS;
};

/** The later of a file's write and change times: a copy may keep the old write time of what it copied. */
export const writtenAt = (stat) => Math.max(stat.mtimeMs, stat.ctimeMs);
