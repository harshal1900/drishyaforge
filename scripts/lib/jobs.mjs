// Local render jobs: one JSON file per job at <workspace>/jobs/<id>/job.json, written atomically.
// The record is the single source of truth for any client (command line, a future UI or MCP server). See docs/ENGINE_CONTRACT.md.
import {createHash, randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {ws, workspaceDir} from './workspace.mjs';

export const SCHEMA_VERSION = 1;
export const TERMINAL = ['done', 'failed', 'cancelled'];
const STATES = ['queued', 'preparing', 'rendering', 'checking', ...TERMINAL];

export const jobsDir = () => ws('jobs');
const fileOf = (id) => {
  if (!/^[\w-]+$/.test(String(id))) throw new Error(`Not a job id: ${id}`);
  return path.join(jobsDir(), id, 'job.json');
};

/** Hides the value of any environment variable that looks like a credential, so a record or log never carries one. */
export const redact = (text, env = process.env) => {
  let out = String(text ?? '');
  for (const [name, value] of Object.entries(env)) if (/(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i.test(name) && value && value.length >= 8) out = out.split(value).join(`[hidden ${name}]`);
  return out;
};

export const sha256 = (file) => `sha256:${createHash('sha256').update(readFileSync(file)).digest('hex')}`;
const inWorkspace = (file) => path.relative(workspaceDir(), file).split(path.sep).join('/');

const write = (job) => {
  const file = fileOf(job.id);
  mkdirSync(path.dirname(file), {recursive: true});
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(job, null, 2) + '\n');
  renameSync(temporary, file); // readers see the old record or the new one, never half of one
};

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };

/** Reads a job. A job whose process has gone without finishing is reported as `stale` rather than left looking busy. */
export const readJob = (id) => {
  const file = fileOf(id);
  if (!existsSync(file)) throw new Error(`No job ${id}`);
  const job = JSON.parse(readFileSync(file, 'utf8'));
  if (job.schemaVersion > SCHEMA_VERSION) throw new Error(`Job ${id} was written by a newer engine (schema ${job.schemaVersion}); this one reads up to ${SCHEMA_VERSION}`);
  return {...job, stale: !TERMINAL.includes(job.state) && job.pid !== undefined && !alive(job.pid)};
};

export const listJobs = ({episode} = {}) => {
  if (!existsSync(jobsDir())) return [];
  const jobs = [];
  for (const id of readdirSync(jobsDir())) {
    if (!existsSync(path.join(jobsDir(), id, 'job.json'))) continue;
    try { jobs.push(readJob(id)); } catch { /* a damaged or newer record must not hide the others */ }
  }
  return jobs.filter((j) => !episode || j.episode === episode).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
};

export const artifacts = (id) => readJob(id).artifacts;

/**
 * Starts a record and returns a handle. Writing a record never stops a render: if the jobs folder cannot be
 * written, the handle warns once and goes on, so existing workflows keep working.
 */
export const startJob = ({episode, take, formats, inputs = [], options = {}, engine = {}}) => {
  const id = `${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}-${randomBytes(3).toString('hex')}`;
  const job = {
    schemaVersion: SCHEMA_VERSION, id, episode, take, formats, engine, pid: process.pid,
    options: Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)),
    inputs: Object.fromEntries(inputs.filter((f) => existsSync(f)).map((f) => [path.basename(f), sha256(f)])),
    state: 'queued', progress: {}, problems: [], artifacts: [], startedAt: new Date().toISOString(),
  };
  let warned = false;
  const save = () => {
    try { write(job); } catch (error) {
      if (!warned) console.warn(`warning: could not record job ${id}: ${redact(error.message)}`);
      warned = true;
    }
  };
  save();
  const state = (next, progress) => {
    if (!STATES.includes(next)) throw new Error(`Unknown job state ${next}`);
    if (TERMINAL.includes(job.state)) return; // a finished job stays finished
    job.state = next;
    if (progress) job.progress = {...job.progress, ...progress};
    if (TERMINAL.includes(next)) job.endedAt = new Date().toISOString();
    save();
  };
  return {
    id, job: () => structuredClone(job), state,
    artifact(kind, file, format) {
      if (!existsSync(file)) return;
      job.artifacts.push({kind, ...(format ? {format} : {}), path: inWorkspace(file), sha256: sha256(file), bytes: statSync(file).size});
      save();
    },
    done: () => state('done'),
    cancel: () => state('cancelled'),
    fail(error) {
      job.problems.push({code: error?.code && /^[A-Z_]+$/.test(error.code) ? error.code : 'RENDER_FAILED', message: redact(String(error?.message ?? error).split('\n').slice(0, 8).join('\n')).slice(0, 2000), ...(job.progress.step ? {step: job.progress.step} : {})});
      state('failed');
    },
  };
};
