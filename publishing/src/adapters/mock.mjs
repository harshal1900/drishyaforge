// A pretend platform, kept in a file so duplicates would be visible. It makes no network calls.
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {AuthError, PermanentError, TransientError, UnknownOutcome} from './errors.mjs';

/** faults: [{step, type: 'transient'|'auth'|'permanent'|'lost_reply'|'interrupted', times}] */
export const createMockPlatform = (home, platform, faults = []) => {
  const file = path.join(home, `mock-${platform}.json`);
  const read = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {uploads: {}, videos: {}, calls: []});
  const write = (state) => writeFileSync(file, JSON.stringify(state, null, 2));
  const fault = (step) => {
    const f = faults.find((x) => x.step === step && (x.times ?? 1) > 0);
    if (f) f.times = (f.times ?? 1) - 1;
    return f?.type;
  };
  const before = (type) => {
    if (type === 'transient') throw new TransientError('Simulated temporary error');
    if (type === 'auth') throw new AuthError('Simulated expired sign-in');
    if (type === 'permanent') throw new PermanentError('Simulated rejection');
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

  const run = async (step, ctx) => {
    const state = read();
    const type = fault(step);
    before(type);
    state.calls.push({step, key: ctx.key, at: ctx.now()});
    if (step === 'upload') {
      // Resumable: the session remembers how far it got, and a finished session never creates a second video.
      const size = ctx.read(ctx.manifest.assets.videos[ctx.config.video]).length;
      const session = (state.uploads[ctx.key] ??= {sent: 0, size, videoId: null});
      if (type === 'interrupted') {
        session.sent = Math.floor(size / 2);
        write(state);
        throw new TransientError('Simulated interrupted upload');
      }
      session.sent = size;
      session.videoId ??= `mock-${platform}-${Object.keys(state.videos).length + 1}`;
      state.videos[session.videoId] ??= {key: ctx.key, title: ctx.config.title, visibility: 'private', publishAt: null, comments: []};
      write(state);
      if (type === 'lost_reply') throw new TransientError('Simulated lost reply after upload');
      return {videoId: session.videoId};
    }
    const video = state.videos[ctx.job.data.videoId];
    if (!video) throw new PermanentError('No uploaded video');
    let result = {};
    if (step === 'thumbnail') video.thumbnail = ctx.config.thumbnail;
    if (step === 'captions') video.captions = ctx.manifest.assets.subtitles[ctx.config.video];
    if (step === 'release') {
      if (ctx.config.scheduleAt) { video.publishAt = ctx.config.scheduleAt; result = {publishAt: Date.parse(ctx.config.scheduleAt)}; }
      else video.visibility = ctx.config.visibility ?? 'public';
    }
    if (step === 'comment') video.comments.push(ctx.config.comment);
    write(state);
    if (type === 'lost_reply') throw new UnknownOutcome('Sent, but no reply came back');
    return result;
  };

  const unschedule = async (ctx) => {
    const state = read();
    const video = state.videos[ctx.job.data.videoId];
    if (video) { video.publishAt = null; video.visibility = 'private'; write(state); }
  };

  return {platform, kind: 'mock', resumable: new Set(['upload']), steps, run, unschedule, inspect: read};
};
