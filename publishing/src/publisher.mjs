// Runs approved work, one recorded step at a time, and re-checks permission before every send.
import {redact, token} from './util.mjs';
import {AuthError, Interrupted, PermanentError, TransientError, UnknownOutcome} from './adapters/errors.mjs';

const LEASE = 15 * 60_000;
const GRACE = 72 * 3600_000; // how long after a scheduled moment its follow-up (the comment) may still be sent
const FINISHED = ['done', 'manual_done', 'skipped'];

export const createPublisher = (service, adapters) => {
  const {store, jobs, touched} = service;
  const {get, run, audit, now} = store;

  /** Writes only while this worker still owns the job, so a slow worker cannot overwrite a newer one. */
  const save = (job) => run('UPDATE jobs SET state=?, steps=?, data=?, attempts=?, next_at=?, lease=?, error=? WHERE episode=? AND platform=? AND owner IS ?',
    job.state, JSON.stringify(job.steps), JSON.stringify(job.data), job.attempts, job.next_at, job.lease, job.error, job.episode, job.platform, job.owner).changes === 1;
  const load = (episode, platform) => jobs(episode).find((j) => j.platform === platform);
  const settle = (job, state, error = '', next = job.next_at) => { Object.assign(job, {state, error: redact(error), next_at: next, lease: 0}); save(job); };
  const cancelled = (job) => service.episode(job.episode).decision === 'cancelled';

  /** Returns why this job may not send this step right now, or null. */
  const blockedBecause = (job, step) => {
    if (service.paused()) return 'paused';
    const e = service.episode(job.episode);
    const a = service.approval(job.episode);
    if (!a || e.decision !== 'approved' || a.version !== job.version || e.version !== job.version) return 'not approved';
    if (!JSON.parse(a.platforms).includes(job.platform)) return 'not approved';
    if (now() > Math.max(a.expires, step.notBefore ? step.notBefore + GRACE : 0)) return 'approval expired';
    // Sending a schedule that is already in the past would publish at once.
    if (step.schedules && step.schedules <= now()) return 'the scheduled time has passed; publish it by hand or leave it private';
    if (!service.unchanged(job.episode, job.version) || !service.intact(job.episode, job.version)) return 'content changed';
    return null;
  };

  const context = (job) => {
    const {manifest} = service.versionOf(job.episode, job.version);
    return {
      manifest, job, config: manifest.platforms[job.platform], now,
      key: `${job.platform}:${job.episode}:${job.version}`,
      read: (relative) => service.readApproved(job.episode, job.version, relative),
      /** Saves something needed for recovery, such as an upload session, before going further. */
      remember: (data) => { Object.assign(job.data, data); if (!save(job)) throw new Interrupted('Another worker took over'); },
      /** Call between chunks. Stops the upload if it was paused, cancelled or taken over. */
      heartbeat: () => {
        job.lease = now() + LEASE;
        if (service.paused() || cancelled(job) || !save(job)) throw new Interrupted('Stopped between chunks');
      },
    };
  };

  /** A job left "running" by a crash: resumable work retries, anything else needs a person. */
  const recover = async () => {
    for (const row of store.all("SELECT episode, platform FROM jobs WHERE state = 'running' AND lease < ?", now())) {
      const owner = token();
      if (run("UPDATE jobs SET owner=? WHERE episode=? AND platform=? AND state='running' AND lease < ?", owner, row.episode, row.platform, now()).changes !== 1) continue;
      const job = load(row.episode, row.platform);
      const step = job.steps.find((s) => s.status === 'sending');
      if (step && !adapters[job.platform].resumable.has(step.name)) settle(job, 'outcome_unknown', `Stopped during "${step.name}". Check ${job.platform} before doing anything.`);
      else if (cancelled(job)) await afterCancel(job);
      else settle(job, 'retry', 'Recovered after an interruption', now());
      audit('system', 'recovered', job.episode, job.version, job.platform);
    }
  };

  /** Removes a platform-held schedule. Returns a note for the person; never throws. */
  const stopSchedule = async (job) => {
    try {
      await adapters[job.platform].unschedule(context(job));
      delete job.data.publishAt;
      settle(job, 'cancelled', `${job.platform}: schedule removed, video left private.`);
    } catch (error) {
      settle(job, 'cancel_failed', `${job.platform}: COULD NOT REMOVE THE SCHEDULE (${error.message}). Unschedule it on the platform now.`);
    }
    audit('system', job.state, job.episode, job.version, job.error);
    return job.error;
  };

  const afterCancel = async (job) => {
    if (job.data.publishAt > now()) return stopSchedule(job);
    settle(job, 'cancelled', `${job.platform}: stopped. Check what is already on the platform.`);
  };

  const work = async (job) => {
    const adapter = adapters[job.platform];
    const limit = service.versionOf(job.episode, job.version).manifest.preferences?.retryLimit ?? 3;
    if (!job.steps.length) job.steps = adapter.steps(context(job)).map((s) => ({...s, status: 'todo'}));
    for (const step of job.steps) {
      if (FINISHED.includes(step.status)) continue;
      if (cancelled(job)) return afterCancel(job);
      const why = blockedBecause(job, step);
      if (why === 'paused') return settle(job, 'queued', 'Publishing is paused');
      if (why) {
        if (why === 'content changed') {
          service.revoke(job.episode, 'system', why);
          run("UPDATE episodes SET decision = 'awaiting_approval', note = ? WHERE id = ?", 'Content changed after approval', job.episode);
        }
        audit('system', 'stopped', job.episode, job.version, `${job.platform}: ${why}`);
        return settle(job, 'blocked', why);
      }
      if (step.manual) continue;
      if (step.notBefore && now() < step.notBefore) return settle(job, 'waiting', '', step.notBefore);
      const sentBefore = Boolean(job.data.sent);
      step.status = 'sending';
      job.data.sent = true;
      // Noted before sending: if the reply is lost, the schedule may exist and cancel must still remove it.
      if (step.schedules) job.data.publishAt = step.schedules;
      job.lease = now() + LEASE;
      if (!save(job)) return;
      try {
        const data = await adapter.run(step.name, context(job));
        Object.assign(job.data, data);
        step.status = 'done';
        job.attempts = 0;
        if (!save(job)) return;
        audit('system', 'step_done', job.episode, job.version, `${job.platform}:${step.name} (${adapter.kind})`);
      } catch (error) {
        audit('system', 'step_failed', job.episode, job.version, `${job.platform}:${step.name}: ${error.message}`);
        const rejected = error instanceof AuthError || error instanceof PermanentError;
        const known = rejected || error instanceof TransientError || error instanceof Interrupted;
        // An answer we did not expect could mean it went through. Only resumable steps may try again by themselves.
        if (error instanceof UnknownOutcome || (!known && !adapter.resumable.has(step.name))) return settle(job, 'outcome_unknown', `"${step.name}": ${error.message}`);
        step.status = 'todo';
        if (rejected) job.data.sent = sentBefore; // the platform said no, so this try created nothing
        if (cancelled(job)) return afterCancel(job);
        if (error instanceof Interrupted) return settle(job, 'queued', error.message, now());
        if (error instanceof AuthError) return settle(job, 'needs_reconnect', error.message);
        if (!(error instanceof PermanentError) && ++job.attempts <= limit) return settle(job, 'retry', error.message, now() + 30_000 * 2 ** (job.attempts - 1));
        return settle(job, 'failed', error.message);
      }
    }
    if (cancelled(job)) return afterCancel(job);
    settle(job, job.steps.every((s) => FINISHED.includes(s.status)) ? 'published' : 'manual_pending');
  };

  /** Processes everything that is due. Safe to call from two places at once: each job is claimed atomically. */
  const runDue = async (only) => {
    if (service.paused()) return;
    await recover();
    for (const row of store.all("SELECT episode, platform, state FROM jobs WHERE state IN ('queued','retry','waiting') AND next_at <= ?", now())) {
      if (only && row.episode !== only) continue;
      const claim = run("UPDATE jobs SET state='running', lease=?, owner=? WHERE episode=? AND platform=? AND state=?", now() + LEASE, token(), row.episode, row.platform, row.state);
      if (claim.changes !== 1) continue;
      await work(load(row.episode, row.platform));
    }
  };

  /** A person reports a manual step as done. This only records a fact, so a pause or expiry does not prevent it. */
  const tick = (episode, platform, name, actor) => {
    const job = load(episode, platform);
    if (!job || job.state !== 'manual_pending') throw new Error('There is no manual step waiting.');
    const step = job.steps.find((s) => s.name === name && s.manual && s.status === 'todo');
    if (!step) throw new Error('That step is not waiting.');
    step.status = 'manual_done';
    audit(actor, 'manual_done', episode, job.version, `${platform}:${name}`);
    settle(job, job.steps.every((s) => FINISHED.includes(s.status)) ? 'published' : 'manual_pending');
  };

  /** After a lost reply, only a person who has looked at the platform can say what happened. */
  const resolve = (episode, platform, happened, actor, externalId = '') => {
    const job = load(episode, platform);
    if (!job || job.state !== 'outcome_unknown') throw new Error('Nothing to resolve.');
    const step = job.steps.find((s) => s.status === 'sending');
    if (happened && step?.name === 'upload') {
      if (!/^[\w-]{5,64}$/.test(externalId)) throw new Error('Enter the video id from the platform, so later steps attach to the right video.');
      job.data.videoId = externalId;
    }
    if (step) step.status = happened ? 'done' : 'todo';
    if (!happened && !job.steps.some((s) => FINISHED.includes(s.status))) delete job.data.sent;
    if (!happened && step?.name === 'upload') { delete job.data.uploadUrl; delete job.data.finalSent; }
    audit(actor, happened ? 'confirmed_sent' : 'confirmed_not_sent', episode, job.version, `${platform}:${step?.name}`);
    settle(job, 'queued', '', now());
  };

  const retry = (episode, platform, actor) => {
    const job = load(episode, platform);
    if (!job || !['failed', 'needs_reconnect'].includes(job.state)) throw new Error('Nothing to retry.');
    job.attempts = 0;
    audit(actor, 'retry_requested', episode, job.version, platform);
    settle(job, 'queued', '', now());
  };

  /** Works even while paused: it only ever stops things. Approval is withdrawn first, whatever happens next. */
  const cancel = async (episode, actor) => {
    store.tx(() => {
      service.revoke(episode, actor, 'cancelled');
      run("UPDATE episodes SET decision = 'cancelled' WHERE id = ?", episode);
    });
    const notes = [];
    for (const job of jobs(episode)) {
      if (job.state === 'running' && job.lease > now()) { notes.push(`${job.platform}: a send is in progress; it stops after the current step.`); continue; }
      // Take the job over, so a worker that stalled cannot write to it afterwards.
      job.owner = token();
      run('UPDATE jobs SET owner = ? WHERE episode = ? AND platform = ?', job.owner, episode, job.platform);
      if (job.state === 'published' && !(job.data.publishAt > now())) { notes.push(`${job.platform}: already public. Remove it by hand on the platform.`); continue; }
      if (job.data.publishAt > now()) { notes.push(await stopSchedule(job)); continue; }
      const note = service.touched(job) ? `${job.platform}: stopped. Check what is already on the platform.` : '';
      if (note) notes.push(note);
      settle(job, 'cancelled', note);
    }
    run('UPDATE episodes SET note = ? WHERE id = ?', notes.join(' '), episode);
    audit(actor, 'cancelled', episode, service.episode(episode).version, notes.join(' '));
    return notes;
  };

  const plan = (episode) => {
    const e = service.episode(episode);
    const {manifest} = service.versionOf(episode, e.version);
    return Object.keys(manifest.platforms).filter((p) => manifest.platforms[p].enabled)
      .flatMap((p) => adapters[p].steps({manifest, config: manifest.platforms[p], now}).map((s) => `${p}: ${s.name}${s.manual ? ' (by hand)' : ` (${adapters[p].kind})`}${s.notBefore ? ` not before ${new Date(s.notBefore).toISOString()}` : ''}`));
  };

  return {runDue, tick, resolve, retry, cancel, plan, adapters};
};
