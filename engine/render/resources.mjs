// How many frames are drawn at once when the person has not said, and where a render's time went.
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
