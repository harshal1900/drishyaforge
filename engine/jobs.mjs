// A durable render queue on disk: <project>/jobs/<id>.json. One worker process runs one job (engine/worker.mjs),
// so a client returns at once, can poll, and can cancel. A job whose worker died is reported as stale.
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {existsSync, readdirSync, readFileSync, rmSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {elsewhere, ownedBy, PLACE, writtenAt} from './owner.mjs';
import {acquireSync} from './render/lock.mjs';
import {EngineError, ID} from './schema.mjs';
import {writeJson} from './store.mjs';

export const FINISHED = ['done', 'failed', 'cancelled'];
const worker = fileURLToPath(new URL('./worker.mjs', import.meta.url));

const jobFile = (projectDir, id) => {
  if (!ID.test(id ?? '')) throw new EngineError('NOT_FOUND', 'no such job');
  return path.join(projectDir, 'jobs', `${id}.json`);
};

export const readJob = (projectDir, id) => {
  const file = jobFile(projectDir, id);
  if (!existsSync(file)) throw new EngineError('NOT_FOUND', `no job "${id}"`);
  const job = JSON.parse(readFileSync(file, 'utf8'));
  // Stale also when the worker's process id has since been given to another program.
  return {...job, stale: !FINISHED.includes(job.state) && job.pid != null && !ownedBy(job.pid, writtenAt(statSync(file)), {place: job.place})};
};

export const listJobs = (projectDir) => {
  const dir = path.join(projectDir, 'jobs');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readJob(projectDir, f.slice(0, -5))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
};

/**
 * Changes a job's record; `changes` is an object or a function of the record. The worker, the client that started it
 * and a canceller are different processes, so the read and the write happen under one lock.
 */
export const updateJob = (projectDir, id, changes) => {
  readJob(projectDir, id); // a job that does not exist makes no lock file
  const release = acquireSync(path.dirname(jobFile(projectDir, id)), id);
  try {
    const {stale, ...job} = readJob(projectDir, id);
    if (FINISHED.includes(job.state)) return job; // a finished job stays finished
    const change = typeof changes === 'function' ? changes(job) : changes;
    const next = {...job, ...change, ...(change.pid ? {place: PLACE} : {})};
    if (FINISHED.includes(next.state)) next.endedAt = new Date().toISOString();
    writeJson(jobFile(projectDir, id), next);
    return next;
  } finally {
    release();
  }
};

export const createJob = (projectDir, {projectId, revision, hash, formats, quality = 'preview', media, localVoiceOnly, timeoutMs, resumedFrom, maxRenders, spendKey, quota}) => {
  const id = `job-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
  writeJson(jobFile(projectDir, id), {id, projectId, revision, hash, formats, quality, state: 'queued', progress: {}, artifacts: [], problems: [], pid: null, createdAt: new Date().toISOString(), ...(media ? {media} : {}), ...(localVoiceOnly ? {localVoiceOnly: true} : {}), ...(timeoutMs ? {timeoutMs} : {}), ...(resumedFrom ? {resumedFrom} : {}), ...(maxRenders ? {maxRenders} : {}), ...(spendKey ? {spendKey} : {}), ...(quota ? {quota} : {})});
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
  // The worker leads its own process group, so the signal reaches the browser and ffmpeg it started. The id of a
  // worker that has gone may belong to another program by now, which must not be signalled.
  // A job run inside this process stops through its own abort signal; on Windows the signal would end the process.
  // An id from another machine or container names some other program here; that worker reads the record instead.
  if (!job.stale && !elsewhere(next.place) && next.pid && next.pid !== process.pid) {
    try { process.kill(process.platform === 'win32' ? next.pid : -next.pid, 'SIGTERM'); } catch { /* already gone */ }
  }
  return next;
};

/**
 * Queues a stopped, failed or abandoned job again; answers the new job's id. Scenes it finished are still in the
 * cache, so only the rest is drawn. Consent to paid voices belonged to the old request and is not carried over.
 */
export const resumeJob = (projectDir, id, {media, localVoiceOnly: localOnly, maxRenders, quota} = {}) => {
  const job = readJob(projectDir, id);
  if (job.state === 'done') throw new EngineError('BAD_REQUEST', 'the job finished; there is nothing to resume');
  if (!FINISHED.includes(job.state)) {
    if (!job.stale) throw new EngineError('BAD_REQUEST', 'the job is still queued or running');
    updateJob(projectDir, id, {state: 'failed', problems: [{code: 'WORKER_LOST', message: 'the render process stopped unexpectedly'}]});
  }
  // A worker that was killed could not remove its partial files.
  rmSync(path.join(projectDir, 'exports', id), {recursive: true, force: true});
  const {projectId, revision, hash, formats, quality, localVoiceOnly, timeoutMs} = job;
  return createJob(projectDir, {projectId, revision, hash, formats, quality, media, localVoiceOnly: localOnly || localVoiceOnly, timeoutMs, resumedFrom: id, maxRenders: maxRenders ?? job.maxRenders, spendKey: job.spendKey ?? id, quota: quota ?? job.quota});
};
