// Runs a command and records wall-clock time, peak memory of its process tree and peak temporary disk.
// Usage: node scripts/bench/measure.mjs <label> <results.jsonl> [--stop-after=<folder>:<n>] -- <command…>
// Memory is the sum of resident sizes sampled once a second; shared memory is counted more than once.
import {execFileSync, spawn} from 'node:child_process';
import {appendFileSync, existsSync, mkdirSync, readdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

const split = process.argv.indexOf('--');
const [label, results, stop] = process.argv.slice(2, split);
const command = process.argv.slice(split + 1);
const temp = path.join(tmpdir(), `df-bench-${process.pid}`);
mkdirSync(temp, {recursive: true});
const [stopDir, stopCount] = stop?.split('=')[1].split(':') ?? [];
const finished = () => (existsSync(stopDir) ? readdirSync(stopDir).filter((f) => f.endsWith('.mp4') && !f.includes('partial')).length : 0);

const started = Date.now();
const child = spawn(command[0], command.slice(1), {stdio: ['ignore', 'inherit', 'inherit'], env: {...process.env, TMPDIR: temp}, detached: true});
let peakMemory = 0, peakTemp = 0, stopped = false;
const sample = () => {
  const rows = execFileSync('ps', ['-axo', 'pid=,pgid=,rss='], {encoding: 'utf8'}).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  // Helpers such as the browser may start their own group, so follow parents as well.
  const parents = new Map(execFileSync('ps', ['-axo', 'pid=,ppid='], {encoding: 'utf8'}).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number)));
  const mine = (pid) => { for (let p = pid; p > 1; p = parents.get(p)) if (p === child.pid) return true; return false; };
  peakMemory = Math.max(peakMemory, rows.filter(([pid, group]) => group === child.pid || mine(pid)).reduce((s, r) => s + r[2], 0));
  try { peakTemp = Math.max(peakTemp, +execFileSync('du', ['-sk', temp], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).split('\t')[0]); } catch {}
  if (stopDir && !stopped && finished() >= Number(stopCount)) { stopped = true; process.kill(-child.pid, 'SIGKILL'); }
};
const timer = setInterval(sample, 1000);
child.on('exit', (code, signal) => {
  clearInterval(timer);
  const record = {label, seconds: +((Date.now() - started) / 1000).toFixed(1), peakMemoryMB: Math.round(peakMemory / 1024), peakTempMB: Math.round(peakTemp / 1024), exit: signal ?? code};
  appendFileSync(results, JSON.stringify(record) + '\n');
  console.log('MEASURED', JSON.stringify(record));
  rmSync(temp, {recursive: true, force: true});
  process.exit(stopped ? 0 : (code ?? 1));
});
