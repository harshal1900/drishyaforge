// Runs one queued render job. Usage: node engine/worker.mjs <projectDir> <jobId>
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {readJob, updateJob} from './jobs.mjs';
import {redact} from '../scripts/lib/jobs.mjs';

/**
 * Where customer credits are required (a hosted service), outside voice services read a render's narration only
 * if the person accepted at least its estimated price when asking for the render. The local voice reads otherwise.
 */
const outsideVoicesRefused = async (job, doc, env) => {
  if (env.DRISHYAFORGE_BILLING_REQUIRED !== 'yes' || doc.brief?.narration?.mode !== 'tts') return false;
  if (job.media?.consent !== true) return true;
  const {narrationEstimate} = await import('./render/narration.mjs');
  const {createSpeaker} = await import('./providers/speak.mjs');
  const {estimatedUsd} = narrationEstimate(doc, {speaker: createSpeaker({env})});
  return estimatedUsd === null || !(job.media.maxUsd >= estimatedUsd);
};

export const runJob = async (projectDir, id, {render, env = process.env} = {}) => {
  const job = readJob(projectDir, id);
  if (job.state !== 'queued') return job;
  const controller = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => controller.abort());
  try {
    const record = JSON.parse(readFileSync(path.join(projectDir, 'revisions', `${String(job.revision).padStart(6, '0')}.json`), 'utf8'));
    const claimed = updateJob(projectDir, id, {state: 'running', startedAt: new Date().toISOString(), pid: process.pid});
    if (claimed.state !== 'running') return claimed; // cancelled before it began
    render ??= (await import('./render/index.mjs')).render;
    const localVoiceOnly = await outsideVoicesRefused(job, record.doc, env);
    const artifacts = await render({
      ...(localVoiceOnly ? {localVoiceOnly} : {}),
      projectDir, doc: record.doc, formats: job.formats, quality: job.quality, outDir: path.join(projectDir, 'exports', id),
      signal: controller.signal, ...(job.timeoutMs ? {timeoutMs: job.timeoutMs} : {}),
      onCheckpoint: ({done, total, ...segment}) => updateJob(projectDir, id, (now) => ({checkpoint: {done, total, segments: [...(now.checkpoint?.segments ?? []), segment]}})),
      // A cancellation whose signal never arrived is still noticed in the record.
      onProgress: (progress) => { if (updateJob(projectDir, id, {progress}).state === 'cancelled') controller.abort(); },
    });
    return updateJob(projectDir, id, controller.signal.aborted ? {state: 'cancelled'} : {state: 'done', artifacts});
  } catch (error) {
    return updateJob(projectDir, id, controller.signal.aborted ? {state: 'cancelled'}
      : {state: 'failed', problems: [{code: error.code ?? 'RENDER_FAILED', message: redact(String(error.message)).slice(0, 2000)}]});
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await runJob(process.argv[2], process.argv[3]);
