// A durable render queue on disk: <project>/jobs/<id>.json. One worker process runs one job (engine/worker.mjs),
// so a client returns at once, can poll, and can cancel. A job whose worker died is reported as stale.
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {EngineError, ID} from './schema.mjs';
import {writeJson} from './store.mjs';

export const FINISHED = ['done', 'failed', 'cancelled'];
const worker = fileURLToPath(new URL('./worker.mjs', import.meta.url));

const jobFile = (projectDir, id) => {
  if (!ID.test(id ?? '')) throw new EngineError('NOT_FOUND', 'no such job');
  return path.join(projectDir, 'jobs', `${id}.json`);
};
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };

export const readJob = (projectDir, id) => {
  const file = jobFile(projectDir, id);
  if (!existsSync(file)) throw new EngineError('NOT_FOUND', `no job "${id}"`);
  const job = JSON.parse(readFileSync(file, 'utf8'));
  return {...job, stale: !FINISHED.includes(job.state) && job.pid != null && !alive(job.pid)};
};

export const listJobs = (projectDir) => {
  const dir = path.join(projectDir, 'jobs');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readJob(projectDir, f.slice(0, -5))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};

export const updateJob = (projectDir, id, changes) => {
  const {stale, ...job} = readJob(projectDir, id);
  if (FINISHED.includes(job.state)) return job; // a finished job stays finished
  const next = {...job, ...changes};
  if (FINISHED.includes(next.state)) next.endedAt = new Date().toISOString();
  writeJson(jobFile(projectDir, id), next);
  return next;
};

export const createJob = (projectDir, {projectId, revision, hash, formats, quality = 'preview', media}) => {
  const id = `job-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
  writeJson(jobFile(projectDir, id), {id, projectId, revision, hash, formats, quality, state: 'queued', progress: {}, artifacts: [], problems: [], pid: null, createdAt: new Date().toISOString(), ...(media ? {media} : {})});
  return id;
};

/** Starts the worker on its own, so it outlives the request that asked for it. */
export const startWorker = (projectDir, id) => {
  const child = spawn(process.execPath, [worker, projectDir, id], {detached: true, stdio: 'ignore'});
  child.unref();
  updateJob(projectDir, id, {pid: child.pid});
  return child.pid;
};

export const cancelJob = (projectDir, id) => {
  const job = readJob(projectDir, id);
  if (FINISHED.includes(job.state)) return job;
  const next = updateJob(projectDir, id, {state: 'cancelled'});
  // The worker leads its own process group, so the signal reaches the browser and ffmpeg it started.
  if (job.pid) {
    try { process.kill(process.platform === 'win32' ? job.pid : -job.pid, 'SIGTERM'); } catch { /* already gone */ }
  }
  return next;
};
