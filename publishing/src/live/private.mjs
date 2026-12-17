// First-upload mode: one private YouTube video with its thumbnail. Nothing can become public from here.
import path from 'node:path';
import {createManualAdapter} from '../adapters/manual.mjs';
import {createApp} from '../app.mjs';
import {dataHome, refuse} from '../util.mjs';
import {liveGate} from './gate.mjs';
import {loadClient} from './connect.mjs';
import {tokenSource} from './oauth.mjs';
import {networkTransport, oauthOnly, privateUploadOnly} from './transport.mjs';
import {createYouTubeAdapter} from './youtube.mjs';
import {planOnly, privateOnly, privatePolicy} from './policy.mjs';

/** Live data is kept apart, so nothing approved or sent in mock mode counts here, and the reverse. */
export const liveHome = () => path.join(dataHome(), 'live');

export const createLiveApp = ({home = liveHome(), now, youtube = planOnly(), baseUrl} = {}) =>
  createApp({home, now, baseUrl, mode: 'live-private', policy: privatePolicy, adapters: {youtube, linkedin: createManualAdapter('linkedin')}});

/** Uploads one episode that the owner has approved on the live review page. */
export const uploadPrivate = async ({id, tokens, confirm, home = liveHome(), env = process.env, now = Date.now, fetchImpl, chunkSize}) => {
  const gate = liveGate({env, home, service: 'youtube'});
  gate();
  const client = loadClient(home);
  let app;
  const approved = () => {
    const a = app.service.approval(id);
    return a && now() <= a.expires && app.service.episode(id).decision === 'approved' && a.version === app.service.episode(id).version;
  };
  // Checked before every request, including each chunk of the upload.
  const permit = () => {
    gate();
    if (!approved()) refuse('There is no current approval for this episode.');
    if (app.service.paused()) refuse('Publishing is paused.');
  };
  const accessToken = tokenSource(networkTransport({gate, allow: oauthOnly, fetchImpl}), {...client, refreshToken: tokens.get, now});
  const youtube = privateOnly(createYouTubeAdapter({gate, accessToken, chunkSize, transport: networkTransport({gate: permit, allow: privateUploadOnly, fetchImpl})}));
  app = createLiveApp({home, now, youtube});
  try {
    if (!approved()) refuse('Approve this episode on the live review page first.');
    const {manifest} = app.service.versionOf(id, app.service.episode(id).version);
    if (!await confirm({title: manifest.platforms.youtube.title, version: app.service.episode(id).version})) refuse('Not confirmed. Nothing was sent.');
    await app.publisher.runDue(id);
    const job = app.service.jobs(id).find((j) => j.platform === 'youtube');
    return {state: job.state, error: job.error, videoId: job.data.videoId ?? null};
  } finally { app.close(); }
};
