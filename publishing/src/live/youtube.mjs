// YouTube Data API v3 adapter. Request formats follow the official pages read on 2026-12-17.
// It has only ever run against a fake transport. See publishing/LIVE.md for what is still unconfirmed.
import {AuthError, Interrupted, PermanentError, TransientError, UnknownOutcome} from '../adapters/errors.mjs';
import {Refused} from '../util.mjs';
import {gated, json} from './gate.mjs';

const API = 'https://youtube.googleapis.com/youtube/v3';
const UPLOAD = 'https://youtube.googleapis.com/upload/youtube/v3';
const CHUNK = 8 * 1024 * 1024; // must be a multiple of 256 KiB
const AUTH_REASONS = ['insufficientPermissions', 'authError', 'expired', 'required', 'forbiddenScope'];

/**
 * safe: repeating this request cannot create a second thing. When false, a missing or server-error
 * answer means "it may have happened", and nothing retries it.
 */
export const failure = (res, safe) => {
  const error = json(res.body).error ?? {};
  const reason = /^\w+$/.test(error.errors?.[0]?.reason) ? error.errors[0].reason : '';
  const what = `YouTube answered ${res.status}${reason && ` (${reason})`}`;
  if (res.status === 401 || AUTH_REASONS.includes(reason)) return new AuthError(what);
  if (res.status === 429 || /rateLimitExceeded/i.test(reason)) return new TransientError(what);
  if (reason === 'quotaExceeded' || reason === 'uploadLimitExceeded') return new PermanentError(`${what}. The daily limit is used up; retry tomorrow.`);
  if (res.status >= 500 || res.status < 400) return safe ? new TransientError(what) : new UnknownOutcome(what);
  return new PermanentError(what);
};

export const createYouTubeAdapter = ({transport, gate, accessToken, chunkSize = CHUNK}) => {
  const send = gated(gate, transport);
  const call = async ({safe, ok = [200], headers = {}, ...request}) => {
    let res;
    for (const renew of [false, true]) {
      const authorization = `Bearer ${await accessToken(renew)}`;
      try { res = await send({...request, headers: {...headers, authorization}}); }
      catch (error) {
        if (error instanceof Refused) throw new Interrupted(error.message); // stopped before it was sent
        throw safe ? new TransientError('Connection to YouTube failed') : new UnknownOutcome('No answer from YouTube');
      }
      if (res.status !== 401) break; // 401 means it was rejected, so one repeat with a new access token is harmless
    }
    if (!ok.includes(res.status)) throw failure(res, safe);
    return res;
  };
  const jsonBody = (value, extra = {}) => ({headers: {'content-type': 'application/json; charset=UTF-8', ...extra}, body: JSON.stringify(value)});

  const videoId = (ctx) => {
    const id = ctx.job.data.videoId;
    if (!/^[\w-]{5,64}$/.test(id ?? '')) throw new PermanentError('There is no uploaded video to work on');
    return id;
  };

  const created = (res) => {
    const {id, status} = json(res.body);
    if (!/^[\w-]{5,64}$/.test(id ?? '')) throw new UnknownOutcome('YouTube accepted the upload but sent no video id');
    if (status?.privacyStatus && status.privacyStatus !== 'private') throw new UnknownOutcome(`YouTube reports video ${id} as ${status.privacyStatus}, not private. Check it now.`);
    return {videoId: id, uploadUrl: null, finalSent: false};
  };

  const upload = async (ctx) => {
    const {manifest, config} = ctx;
    if (manifest.disclosures.paidPromotion) throw new PermanentError('A paid promotion must be declared by hand; upload this one in YouTube Studio');
    const bytes = ctx.read(manifest.assets.videos[config.video]);
    const size = bytes.length;
    let url = ctx.job.data.uploadUrl;
    let offset = 0;

    const stored = (res) => { const end = /^bytes=0-(\d+)$/.exec(res.headers.range ?? '')?.[1]; return end ? Number(end) + 1 : 0; };
    if (url) {
      const res = await call({method: 'PUT', url, safe: true, ok: [200, 201, 308, 404], headers: {'content-length': '0', 'content-range': `bytes */${size}`}});
      if (res.status === 200 || res.status === 201) return created(res);
      if (res.status === 404) {
        // The session is gone. If the last byte had been sent, the video may exist, so do not start again.
        if (ctx.job.data.finalSent) throw new UnknownOutcome('The upload session expired after the whole file was sent');
        url = null;
      } else offset = stored(res);
    }
    if (!url) {
      const res = await call({method: 'POST', url: `${UPLOAD}/videos?uploadType=resumable&part=snippet,status&notifySubscribers=false`, safe: true,
        ...jsonBody({
          snippet: {title: config.title, description: config.description, tags: config.tags},
          status: {privacyStatus: 'private', selfDeclaredMadeForKids: manifest.disclosures.madeForKids, containsSyntheticMedia: manifest.disclosures.syntheticMedia},
        }, {'x-upload-content-length': String(size), 'x-upload-content-type': 'video/mp4'}),
      });
      url = res.headers.location;
      if (!/^https:\/\/[a-z0-9.-]+\.googleapis\.com\//.test(url ?? '')) throw new PermanentError('YouTube did not give a safe upload address');
      ctx.remember({uploadUrl: url, finalSent: false});
    }
    while (offset < size) {
      ctx.heartbeat();
      const end = Math.min(offset + chunkSize, size);
      if (end === size) ctx.remember({finalSent: true});
      const res = await call({method: 'PUT', url, safe: true, ok: [200, 201, 308], body: bytes.subarray(offset, end),
        headers: {'content-type': 'video/mp4', 'content-length': String(end - offset), 'content-range': `bytes ${offset}-${end - 1}/${size}`}});
      if (res.status !== 308) return created(res);
      if (stored(res) <= offset) throw new TransientError('The upload did not move forward');
      offset = stored(res);
    }
    throw new TransientError('All bytes were sent but YouTube has not confirmed the video');
  };

  // videos.update replaces the whole "status" part, so every value to keep is sent.
  const setStatus = (ctx, extra) => call({method: 'PUT', url: `${API}/videos?part=status`, safe: true, ...jsonBody({id: videoId(ctx), status: {
    embeddable: true, publicStatsViewable: true, license: 'youtube',
    selfDeclaredMadeForKids: ctx.manifest.disclosures.madeForKids, containsSyntheticMedia: ctx.manifest.disclosures.syntheticMedia, ...extra,
  }})});

  const run = async (step, ctx) => {
    const {config, manifest} = ctx;
    if (step === 'upload') return upload(ctx);
    const id = videoId(ctx);
    if (step === 'thumbnail') {
      const type = /\.png$/i.test(config.thumbnail) ? 'image/png' : 'image/jpeg';
      await call({method: 'POST', url: `${UPLOAD}/thumbnails/set?videoId=${id}&uploadType=media`, safe: true, headers: {'content-type': type}, body: ctx.read(config.thumbnail)});
    } else if (step === 'captions') {
      const boundary = `df-${Buffer.from(ctx.key).toString('hex').slice(-24)}`;
      const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({snippet: {videoId: id, language: manifest.language, name: ''}})}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`;
      // 409 means captions with this language and name are already there, so a repeat is harmless.
      await call({method: 'POST', url: `${UPLOAD}/captions?uploadType=multipart&part=snippet`, safe: true, ok: [200, 409],
        headers: {'content-type': `multipart/related; boundary=${boundary}`}, body: Buffer.concat([Buffer.from(head), ctx.read(manifest.assets.subtitles[config.video]), Buffer.from(`\r\n--${boundary}--\r\n`)])});
    } else if (step === 'release') {
      if (config.scheduleAt) {
        await setStatus(ctx, {privacyStatus: 'private', publishAt: new Date(config.scheduleAt).toISOString()});
        return {publishAt: Date.parse(config.scheduleAt)};
      }
      if (config.visibility !== 'private') await setStatus(ctx, {privacyStatus: config.visibility});
    } else if (step === 'comment') {
      await call({method: 'POST', url: `${API}/commentThreads?part=snippet`, safe: false, ...jsonBody({snippet: {videoId: id, topLevelComment: {snippet: {textOriginal: config.comment}}}})});
    } else throw new PermanentError(`Unknown step: ${step}`);
    return {};
  };

  /** Removes the schedule and then asks YouTube whether it is really gone. */
  const unschedule = async (ctx) => {
    await setStatus(ctx, {privacyStatus: 'private'});
    const res = await call({method: 'GET', url: `${API}/videos?part=status&id=${videoId(ctx)}`, safe: true});
    const status = json(res.body).items?.[0]?.status;
    if (!status || status.publishAt || status.privacyStatus !== 'private') throw new PermanentError('YouTube does not confirm that the schedule was removed');
  };

  const steps = ({manifest, config}) => {
    const at = config.scheduleAt ? Date.parse(config.scheduleAt) : undefined;
    return [
      {name: 'upload'},
      ...(config.thumbnail ? [{name: 'thumbnail'}] : []),
      ...(manifest.assets.subtitles?.[config.video] ? [{name: 'captions'}] : []),
      {name: 'release', schedules: at},
      ...(config.comment ? [{name: 'comment', notBefore: at && at + 5 * 60_000}, {name: 'pin_comment', manual: true}] : []),
    ];
  };

  return {platform: 'youtube', kind: 'live', resumable: new Set(['upload', 'thumbnail', 'captions', 'release']), steps, run, unschedule};
};
