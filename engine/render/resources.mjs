// How many frames are drawn at once when the person has not said, and where a render's time went.
import {execFile} from 'node:child_process';
import {readdirSync, readFileSync} from 'node:fs';
import {availableParallelism, cpus, totalmem} from 'node:os';
import {freeBytes} from '../limits.mjs';

const GB = 2 ** 30;
/** The memory this process may use: a container's limit where there is one, which the machine's total ignores. */
export const memoryLimit = ({total = totalmem(), limit = process.constrainedMemory?.()} = {}) => (limit > 0 && limit < total ? limit : total);

/** What a measurement was made on. */
export const hostInfo = () => ({
  platform: process.platform, arch: process.arch, node: process.versions.node,
  cpus: availableParallelism(), cpuModel: cpus()[0]?.model?.trim() ?? null, memoryBytes: memoryLimit(),
});

/**
 * Watches the whole machine until stop(): the least memory available and the least free space on the disk holding
 * `dir`. A figure the system cannot give is null.
 */
export const hostMeter = ({dir, intervalMs = 1000, available = () => process.availableMemory?.() ?? null, free = freeBytes} = {}) => {
  const lowest = (a, b) => (b === null ? a : a === null ? b : Math.min(a, b));
  let memory = null, disk = null;
  const sample = () => { memory = lowest(memory, available()); if (dir) disk = lowest(disk, free(dir)); };
  sample();
  const timer = setInterval(sample, intervalMs);
  timer.unref?.();
  return {sample, stop: () => { clearInterval(timer); sample(); return {minAvailableMemoryBytes: memory, minFreeDiskBytes: disk}; }};
};

/** Half the processors, and one browser tab per 1.5 GB of memory beyond 2 GB left for everything else. */
export const defaultConcurrency = ({cpus = availableParallelism(), memory = memoryLimit()} = {}) =>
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
 * browser processes that had exited, and is null where unavailable; treeMeter() below samples them while they run.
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

// Child processes (FFmpeg, voice, browser) while they run. Each system is asked for every process as
// {pid, ppid, cpuMs, rssBytes}; only Node and what the system ships are used.

/** One /proc/<pid>/stat. Ticks are 1/100 s and resident pages 4 KiB, as on the usual Linux builds. */
export const parseProcStat = (stat) => {
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  const row = {pid: parseInt(stat, 10), ppid: Number(fields[1]), cpuMs: (Number(fields[11]) + Number(fields[12])) * 10, rssBytes: Number(fields[21]) * 4096};
  return Object.values(row).every(Number.isFinite) ? row : null;
};

/** `ps -A -o pid=,ppid=,rss=,time=`: RSS in KiB; time as [[days-]hours:]minutes:seconds. */
export const parsePs = (text) => String(text).split('\n').flatMap((line) => {
  const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(?:(\d+)-)?([\d:.,]+)\s*$/.exec(line);
  if (!m) return [];
  const clock = m[5].replace(',', '.').split(':').reduce((t, part) => t * 60 + Number(part), 0);
  const cpuMs = Math.round((Number(m[4] ?? 0) * 86400 + clock) * 1000);
  return Number.isFinite(cpuMs) ? [{pid: Number(m[1]), ppid: Number(m[2]), cpuMs, rssBytes: Number(m[3]) * 1024}] : [];
});

/** Win32_Process as CSV. Processor times are in 100 ns, the working set in bytes; columns are found by name. */
export const parseCimCsv = (text) => {
  const [head = '', ...lines] = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
  const cells = (line) => line.split(',').map((c) => c.replace(/^"|"$/g, ''));
  const names = cells(head);
  const at = ['ProcessId', 'ParentProcessId', 'KernelModeTime', 'UserModeTime', 'WorkingSetSize'].map((n) => names.indexOf(n));
  if (at.includes(-1)) return [];
  return lines.filter(Boolean).flatMap((line) => {
    const c = cells(line);
    const [pid, ppid, kernel, user, rss] = at.map((i) => Number(c[i] || 0));
    return Number.isInteger(pid) && pid > 0 ? [{pid, ppid, cpuMs: (kernel + user) / 10000, rssBytes: rss}] : [];
  });
};

/** Every process below `root`, leaving out `skip` and what it started. */
export const descendants = (rows, root, skip) => {
  const under = new Map();
  for (const row of rows) under.set(row.ppid, [...(under.get(row.ppid) ?? []), row]);
  const found = [], seen = new Set([root, skip]), queue = [root];
  while (queue.length) {
    for (const row of under.get(queue.pop()) ?? []) {
      if (seen.has(row.pid)) continue;
      seen.add(row.pid);
      found.push(row);
      queue.push(row.pid);
    }
  }
  return found;
};

const run = (command, args, {signal, timeoutMs = 10_000} = {}) => new Promise((resolve, reject) => {
  const child = execFile(command, args, {timeout: timeoutMs, maxBuffer: 16 * 2 ** 20, windowsHide: true, signal, env: {...process.env, LC_ALL: 'C'}},
    (error, stdout) => (error ? reject(error) : resolve({stdout, pid: child.pid})));
});

const CIM = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,KernelModeTime,UserModeTime,WorkingSetSize | ConvertTo-Csv -NoTypeInformation';

/** How this system lists its processes, or null where none of the three applies. */
export const processSource = (platform = process.platform, {exec = run, list = () => readdirSync('/proc'), read = (pid) => readFileSync(`/proc/${pid}/stat`, 'utf8')} = {}) => {
  if (platform === 'linux') {
    return {name: 'proc', intervalMs: 500, rows: async () => ({rows: list().filter((n) => /^\d+$/.test(n)).flatMap((pid) => {
      try { return parseProcStat(read(pid)) ?? []; } catch { return []; } // gone between the two reads
    })})};
  }
  const [name, command, args, parse, intervalMs] = platform === 'darwin' ? ['ps', '/bin/ps', ['-A', '-o', 'pid=,ppid=,rss=,time='], parsePs, 1000]
    : platform === 'win32' ? ['powershell-cim', 'powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', CIM], parseCimCsv, 3000] : [];
  if (!name) return null;
  return {name, intervalMs, rows: async (options) => { const {stdout, pid} = await exec(command, args, options); return {rows: parse(stdout), skip: pid}; }};
};

/**
 * Samples this process's children until stop(). Never throws and gives up after three failures in a row.
 * Processor time counts from the first sample and misses what a process used after it was last seen, so it is a
 * lower bound; memory is the largest sum of resident sets seen at once (shared pages counted in each).
 */
export const treeMeter = ({source = processSource(), root = process.pid, intervalMs = source?.intervalMs} = {}) => {
  const seen = new Map(), control = new AbortController();
  let samples = 0, failures = 0, peak = 0, spent = 0, timer, pending, stopped = !source;

  const take = async () => {
    try {
      const {rows, skip} = await source.rows({signal: control.signal});
      if (!rows.length) throw new Error('no processes listed');
      const tree = descendants(rows, root, skip);
      for (const {pid, cpuMs} of tree) {
        const known = seen.get(pid);
        // A time that went back means the number now belongs to another process.
        if (known && cpuMs < known.last) spent += known.last - known.base;
        seen.set(pid, {base: known ? (cpuMs < known.last ? 0 : known.base) : samples ? 0 : cpuMs, last: cpuMs});
      }
      peak = Math.max(peak, tree.reduce((n, p) => n + p.rssBytes, 0));
      samples++;
      failures = 0;
    } catch {
      if (++failures >= 3) stopped = true;
    }
  };
  /** One sample now; waits for one already under way. */
  const sample = () => (stopped ? Promise.resolve() : (pending ??= take().finally(() => { pending = undefined; })));
  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(() => sample().then(schedule), intervalMs);
    timer.unref?.();
  };
  sample().then(schedule);

  return {
    sample,
    stop() {
      stopped = true;
      clearTimeout(timer);
      control.abort();
      const cpu = [...seen.values()].reduce((n, p) => n + p.last - p.base, spent);
      return samples ? {childCpuMs: Math.round(cpu), childPeakRssBytes: peak, childSource: source.name, childSamples: samples}
        : {childCpuMs: null, childPeakRssBytes: null, childSource: null, childSamples: 0};
    },
  };
};

/** The meter's figures with the tree samples; on Linux the kernel's total for exited children is kept when larger. */
export const withTree = (used, tree) => {
  const exact = used.childCpuMs, sampled = tree.childCpuMs;
  const fromKernel = exact !== null && (sampled === null || exact >= sampled);
  return {...used, ...tree, childCpuMs: fromKernel ? exact : sampled, childCpuSource: fromKernel ? '/proc/self/stat' : tree.childSource};
};
