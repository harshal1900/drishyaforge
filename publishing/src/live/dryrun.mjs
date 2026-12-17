// Shows the requests a first upload would make. It builds them with the real adapter and an in-memory stand-in:
// no transport, token store or database is loaded, so it cannot send or record anything.
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {assetPath, draftManifest, loadManifest, manifestPath, problems, unanswered} from '../manifest.mjs';
import {redact, refuse} from '../util.mjs';
import {privateOnly, privatePolicy} from './policy.mjs';
import {createYouTubeAdapter} from './youtube.mjs';

export const dryRun = async (folder) => {
  folder = path.resolve(folder);
  const manifest = existsSync(manifestPath(folder)) ? loadManifest(folder) : draftManifest(folder);
  const bad = problems(manifest);
  if (bad.length) refuse(bad.join('; '));
  const config = manifest.platforms.youtube;
  if (!config?.enabled) refuse('YouTube is not enabled for this episode.');
  const lines = ['DRY RUN: nothing is sent, and no sign-in is used.'];
  if (unanswered(manifest).length) lines.push(`Still to answer on the review page: ${unanswered(manifest).join(', ')}`);
  try { privatePolicy(manifest, ['youtube']); } catch (error) { lines.push(`Would be refused at approval: ${error.message}`); }

  let size = 0;
  const transport = async (req) => {
    const body = typeof req.body === 'string' ? req.body : req.body ? `(${req.body.length} bytes)` : '';
    lines.push(redact(`${req.method} ${req.url.replace(/(upload_id=)[^&]+/, '$1[session]')}${req.headers['content-range'] ? ` [${req.headers['content-range']}]` : ''} ${body}`).trim());
    if (req.method === 'POST' && req.url.includes('uploadType=resumable')) return {status: 200, headers: {location: 'https://youtube.googleapis.com/upload/youtube/v3/videos?upload_id=dry'}, body: ''};
    const end = /-(\d+)\/(\d+)$/.exec(req.headers['content-range'] ?? '');
    if (end && Number(end[1]) + 1 < Number(end[2])) return {status: 308, headers: {range: `bytes=0-${end[1]}`}, body: ''};
    size = Number(end?.[2] ?? size);
    return {status: 200, headers: {}, body: JSON.stringify({id: 'DRYRUN00000', status: {privacyStatus: 'private'}})};
  };
  const adapter = privateOnly(createYouTubeAdapter({gate: () => {}, transport, accessToken: async () => 'dry-run'}));
  const ctx = {manifest, config, key: 'dry-run', job: {data: {}}, read: (relative) => readFileSync(assetPath(folder, relative)), remember: (d) => Object.assign(ctx.job.data, d), heartbeat: () => {}};
  for (const step of adapter.steps(ctx)) Object.assign(ctx.job.data, await adapter.run(step.name, ctx));
  lines.push(`Video size: ${size} bytes. Captions and the first comment are not sent in first-upload mode.`);
  return lines;
};
