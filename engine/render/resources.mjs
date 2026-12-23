// How many frames are drawn at once when the person has not said, and where a render's time went.
import {readFileSync} from 'node:fs';
import {availableParallelism, totalmem} from 'node:os';

const GB = 2 ** 30;
/** Half the processors, and one browser tab per 1.5 GB of memory beyond 2 GB left for everything else. */
export const defaultConcurrency = ({cpus = availableParallelism(), memory = totalmem()} = {}) =>
  Math.max(1, Math.min(Math.ceil(cpus / 2), Math.floor((memory - 2 * GB) / (1.5 * GB))));

/** Adds up milliseconds by stage. */
export const stopwatch = (now = () => performance.now()) => {
  const spent = {}, start = now();
  let stage = 'preflight', since = start;
  const lap = (next) => {
    const at = now();
    spent[stage] = (spent[stage] ?? 0) + at - since;
    stage = next;
    since = at;
  };
  return {lap, read: () => { lap(stage); return {totalMs: Math.round(now() - start), stagesMs: Object.fromEntries(Object.entries(spent).map(([k, v]) => [k, Math.round(v)]))}; }};
};

/** CPU of exited child processes in milliseconds, or null where the system does not keep it (only Linux does). */
export const childCpuMs = (read = () => readFileSync('/proc/self/stat', 'utf8')) => {
  try {
    // Fields after the bracketed name, which may hold spaces: cutime and cstime are the 16th and 17th, in 1/100 s.
    const stat = read(), fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    const ticks = Number(fields[13]) + Number(fields[14]);
    return Number.isFinite(ticks) ? ticks * 10 : null;
  } catch { return null; }
};

/**
 * What a stretch of work cost this process, from when this is called. `childCpuMs` covers the FFmpeg, voice and
 * browser processes that had exited, and is null where unavailable; their memory is not measured anywhere.
 */
export const usageMeter = ({cpu = process.cpuUsage, resources = process.resourceUsage, children = childCpuMs} = {}) => {
  const before = cpu(), childBefore = children();
  return () => {
    const spent = cpu(before), childNow = children();
    return {
      cpuMs: Math.round((spent.user + spent.system) / 1000), peakRssBytes: resources().maxRSS * 1024,
      childCpuMs: childNow === null || childBefore === null ? null : childNow - childBefore,
    };
  };
};
