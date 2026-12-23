// Runs one queued render job. Usage: node engine/worker.mjs <projectDir> <jobId>
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {readJob, updateJob} from './jobs.mjs';
import {redact} from '../scripts/lib/jobs.mjs';

export const runJob = async (projectDir, id, {render} = {}) => {
  const job = readJob(projectDir, id);
  if (job.state !== 'queued') return job;
  const controller = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => controller.abort());
  try {
    const record = JSON.parse(readFileSync(path.join(projectDir, 'revisions', `${String(job.revision).padStart(6, '0')}.json`), 'utf8'));
    updateJob(projectDir, id, {state: 'running', startedAt: new Date().toISOString(), pid: process.pid});
    render ??= (await import('./render/index.mjs')).render;
    const artifacts = await render({
      projectDir, doc: record.doc, formats: job.formats, quality: job.quality, outDir: path.join(projectDir, 'exports', id),
      signal: controller.signal, onProgress: (progress) => updateJob(projectDir, id, {progress}),
    });
    return updateJob(projectDir, id, controller.signal.aborted ? {state: 'cancelled'} : {state: 'done', artifacts});
  } catch (error) {
    return updateJob(projectDir, id, controller.signal.aborted ? {state: 'cancelled'}
      : {state: 'failed', problems: [{code: error.code ?? 'RENDER_FAILED', message: redact(String(error.message)).slice(0, 2000)}]});
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await runJob(process.argv[2], process.argv[3]);
