// Runs one queued render job. Usage: node engine/worker.mjs <projectDir> <jobId>
import {existsSync, readFileSync, rmSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {readJob, updateJob} from './jobs.mjs';
import {renderSlot} from './limits.mjs';
import {reserve, watch} from './quota.mjs';
import {autoRecovery, recoverProject, sweepAtStart} from './recovery.mjs';
import {pruneCache} from './render/cache.mjs';
import {EngineError} from './schema.mjs';
import {redact} from '../scripts/lib/jobs.mjs';

/**
 * Where customer credits are required (a hosted service), outside voice services read a render's narration only
 * if the person accepted at least its estimated price when asking for the render. The local voice reads otherwise.
 */
const outsideVoicesRefused = async (job, doc, env) => {
  if (doc.brief?.narration?.mode !== 'tts') return false;
  // Accepted in credits on a hosted service: a worker with no billing hook (one the server spawned) cannot charge.
  if (job.media?.billed && !(await import('./providers/budget.mjs')).hasBillingHook()) return true;
  if (env.DRISHYAFORGE_BILLING_REQUIRED !== 'yes') return false;
  if (job.media?.consent !== true) return true;
  const {narrationEstimate} = await import('./render/narration.mjs');
  const {createSpeaker} = await import('./providers/speak.mjs');
  const {estimatedUsd} = narrationEstimate(doc, {speaker: createSpeaker({env})});
  return estimatedUsd === null || !(job.media.maxUsd >= estimatedUsd);
};

export const runJob = async (projectDir, id, {render, env = process.env} = {}) => {
  const job = readJob(projectDir, id);
  if (job.state !== 'queued') return job;
  // Whatever a killed render or derive left in this project goes before more is written.
  sweepAtStart(env);
  if (autoRecovery(env)) {
    try { recoverProject(projectDir); } catch (error) { console.error(`recovery failed: ${error.message}`); }
  }
  const controller = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => controller.abort());
  let release, hold, unwatch, full;
  const outDir = path.join(projectDir, 'exports', id);
  const cacheDir = path.join(projectDir, 'cache');
  const failed = (error) => updateJob(projectDir, id, {state: 'failed', problems: [{code: error.code ?? 'RENDER_FAILED', message: redact(String(error.message)).slice(0, 2000)}]});
  // Over quota: what can be made again is given up, then the render's own files.
  const overQuota = (error) => {
    discard();
    pruneCache(cacheDir, {maxBytes: 0, maxAgeMs: 0, graceMs: 0});
    return failed(error);
  };
  // What a failed or cancelled render had written can never be downloaded, so it must not stay on the quota.
  const discard = () => rmSync(path.join(projectDir, 'exports', id), {recursive: true, force: true});
  const stopped = () => { discard(); return updateJob(projectDir, id, {state: 'cancelled'}); };
  try {
    // Waits as a queued job while every place is taken; cancelling ends the wait.
    release = await renderSlot({count: Number(env.DRISHYAFORGE_MAX_RENDERS) || job.maxRenders, dir: env.DRISHYAFORGE_SLOTS_DIR || undefined,
      stopped: () => controller.signal.aborted || readJob(projectDir, id).state !== 'queued'});
    if (!release) return updateJob(projectDir, id, {state: 'cancelled'});
    const record = JSON.parse(readFileSync(path.join(projectDir, 'revisions', `${String(job.revision).padStart(6, '0')}.json`), 'utf8'));
    // Claimed only while still queued, so two workers cannot both run it.
    let mine = false;
    const claimed = updateJob(projectDir, id, (now) => {
      mine = now.state === 'queued';
      return mine ? {state: 'running', startedAt: new Date().toISOString(), pid: process.pid} : {};
    });
    if (!mine) return claimed; // cancelled before it began, or taken by another worker
    if (job.quota) {
      hold = reserve({limits: job.quota, tenantDir: path.dirname(projectDir), projectDir, paths: [outDir, cacheDir]});
      unwatch = watch(hold, (error) => { full = error; controller.abort(); });
    }
    render ??= (await import('./render/index.mjs')).render;
    const localVoiceOnly = job.localVoiceOnly === true || await outsideVoicesRefused(job, record.doc, env);
    const artifacts = await render({
      ...(localVoiceOnly ? {localVoiceOnly} : {}),
      // A resumed job keeps the key of the job it continues, so a per-job spending cap is not reset by resuming.
      spendScope: {project: job.projectId, job: job.spendKey ?? id},
      projectDir, doc: record.doc, jobId: id, revision: job.revision, formats: job.formats, quality: job.quality, outDir,
      signal: controller.signal, ...(job.timeoutMs ? {timeoutMs: job.timeoutMs} : {}),
      onCheckpoint: ({done, total, ...segment}) => updateJob(projectDir, id, (now) => ({checkpoint: {done, total, segments: [...(now.checkpoint?.segments ?? []), segment]}})),
      // A cancellation whose signal never arrived is still noticed in the record.
      onProgress: (progress) => { if (updateJob(projectDir, id, {progress}).state === 'cancelled') controller.abort(); },
    });
    // The job is done when the files are made; what the technical checks found travels with it.
    unwatch?.();
    // A render quicker than the watch is measured once more; the cache is given up before the files are.
    if (hold && !full && !hold.ensure(0)) {
      pruneCache(cacheDir, {maxBytes: 0, maxAgeMs: 0, graceMs: 0});
      if (!hold.ensure(0)) full = new EngineError('QUOTA_EXCEEDED', 'the finished files do not fit the storage quota; they were removed');
    }
    if (full) return overQuota(full);
    const report = path.join(outDir, 'qa.json');
    const qa = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')).status : undefined;
    if (controller.signal.aborted) return stopped();
    const done = updateJob(projectDir, id, {state: 'done', artifacts, ...(qa ? {qa} : {})});
    if (done.state !== 'done') discard(); // cancelled while the last files were written
    return done;
  } catch (error) {
    if (full) return overQuota(full);
    if (controller.signal.aborted) return stopped();
    discard();
    return failed(error);
  } finally {
    unwatch?.();
    hold?.release();
    release?.();
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await runJob(process.argv[2], process.argv[3]);
