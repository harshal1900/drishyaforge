// Runs approved work, one recorded step at a time, and re-checks permission before every send.
import {fileHash} from './util.mjs';
import {AuthError, TransientError, UnknownOutcome} from './adapters/errors.mjs';

const LEASE = 15 * 60_000;

export const createPublisher = (service, adapters) => {
  const {store, jobs, touched} = service;
  const {get, run, audit, now} = store;

  const save = (job) => run('UPDATE jobs SET state=?, steps=?, data=?, attempts=?, next_at=?, lease=?, error=? WHERE episode=? AND platform=?',
    job.state, JSON.stringify(job.steps), JSON.stringify(job.data), job.attempts, job.next_at, job.lease, job.error, job.episode, job.platform);
  const load = (episode, platform) => jobs(episode).find((j) => j.platform === platform);
  const settle = (job, state, error = '', next = job.next_at) => { Object.assign(job, {state, error, next_at: next, lease: 0}); save(job); };

  /** Returns why this job may not send right now, or null. */
  const blockedBecause = (job) => {
    if (service.paused()) return 'paused';
    const e = service.episode(job.episode);
    const a = service.approval(job.episode);
    if (!a || e.decision !== 'approved' || a.version !== job.version || e.version !== job.version) return 'not approved';
    if (!JSON.parse(a.platforms).includes(job.platform)) return 'not approved';
    if (!touched(job) && now() > a.expires) return 'approval expired';
    if (!service.unchanged(job.episode, job.version)) return 'content changed';
    const {files} = service.versionOf(job.episode, job.version);
    for (const [relative, hash] of Object.entries(files)) {
      try { if (fileHash(service.snapshotFile(job.version, relative)) !== hash) return 'content changed'; } catch { return 'content changed'; }
    }
    return null;
  };

  const context = (job) => {
    const {manifest} = service.versionOf(job.episode, job.version);
    return {
      manifest, job, config: manifest.platforms[job.platform], now,
      key: `${job.platform}:${job.episode}:${job.version}`,
      file: (relative) => service.snapshotFile(job.version, relative),
      heartbeat: () => { job.lease = now() + LEASE; save(job); },
    };
  };

  /** A job left "running" by a crash: resumable work retries, anything else needs a person. */
  const recover = () => {
    for (const row of store.all("SELECT episode, platform FROM jobs WHERE state = 'running' AND lease < ?", now())) {
      const job = load(row.episode, row.platform);
      const step = job.steps.find((s) => s.status === 'sending');
      if (step && !adapters[job.platform].resumable.has(step.name)) settle(job, 'outcome_unknown', `Stopped during "${step.name}". Check ${job.platform} before doing anything.`);
      else settle(job, 'retry', 'Recovered after an interruption', now());
      audit('system', 'recovered', job.episode, job.version, job.platform);
    }
  };

  const work = async (job) => {
    const adapter = adapters[job.platform];
    const limit = service.versionOf(job.episode, job.version).manifest.preferences?.retryLimit ?? 3;
    if (!job.steps.length) job.steps = adapter.steps(context(job)).map((s) => ({...s, status: 'todo'}));
    for (const step of job.steps) {
      if (['done', 'manual_done', 'skipped'].includes(step.status)) continue;
      const why = blockedBecause(job);
      if (why === 'paused') return settle(job, 'queued', 'Publishing is paused');
      if (why) {
        if (why === 'content changed') service.revoke(job.episode, 'system', why);
        if (why === 'content changed') run("UPDATE episodes SET decision = 'awaiting_approval', note = ? WHERE id = ?", 'Content changed after approval', job.episode);
        audit('system', 'stopped', job.episode, job.version, `${job.platform}: ${why}`);
        return settle(job, 'blocked', why);
      }
      if (step.manual) continue;
      if (step.notBefore && now() < step.notBefore) return settle(job, 'waiting', '', step.notBefore);
      step.status = 'sending';
      // Noted before sending: if the reply is lost, the schedule may exist and cancel must still remove it.
      if (step.schedules) job.data.publishAt = step.schedules;
      job.lease = now() + LEASE;
      save(job);
      try {
        const data = await adapter.run(step.name, context(job));
        Object.assign(job.data, data);
        step.status = 'done';
        job.attempts = 0;
        save(job);
        audit('system', 'step_done', job.episode, job.version, `${job.platform}:${step.name} (${adapter.kind})`);
      } catch (error) {
        audit('system', 'step_failed', job.episode, job.version, `${job.platform}:${step.name}: ${error.message}`);
        if (error instanceof UnknownOutcome) return settle(job, 'outcome_unknown', `"${step.name}": ${error.message}`);
        step.status = 'todo';
        if (error instanceof AuthError) return settle(job, 'needs_reconnect', error.message);
        if (error instanceof TransientError && ++job.attempts <= limit) return settle(job, 'retry', error.message, now() + 30_000 * 2 ** (job.attempts - 1));
        return settle(job, 'failed', error.message);
      }
    }
    settle(job, job.steps.every((s) => ['done', 'manual_done', 'skipped'].includes(s.status)) ? 'published' : 'manual_pending');
  };

  /** Processes everything that is due. Safe to call from two places at once: each job is claimed atomically. */
  const runDue = async () => {
    if (service.paused()) return;
    recover();
    for (const row of store.all("SELECT episode, platform, state FROM jobs WHERE state IN ('queued','retry','waiting') AND next_at <= ?", now())) {
      const claim = run("UPDATE jobs SET state='running', lease=? WHERE episode=? AND platform=? AND state=?", now() + LEASE, row.episode, row.platform, row.state);
      if (claim.changes !== 1) continue;
      await work(load(row.episode, row.platform));
    }
  };

  /** A person reports a manual step as done. */
  const tick = (episode, platform, name, actor) => {
    const job = load(episode, platform);
    if (!job || job.state !== 'manual_pending') throw new Error('There is no manual step waiting.');
    const why = blockedBecause(job);
    if (why) throw new Error(`Not allowed now: ${why}`);
    const step = job.steps.find((s) => s.name === name && s.manual && s.status === 'todo');
    if (!step) throw new Error('That step is not waiting.');
    step.status = 'manual_done';
    audit(actor, 'manual_done', episode, job.version, `${platform}:${name}`);
    settle(job, job.steps.every((s) => ['done', 'manual_done', 'skipped'].includes(s.status)) ? 'published' : 'manual_pending');
  };

  /** After a lost reply, only a person who has looked at the platform can say what happened. */
  const resolve = (episode, platform, happened, actor) => {
    const job = load(episode, platform);
    if (!job || job.state !== 'outcome_unknown') throw new Error('Nothing to resolve.');
    const step = job.steps.find((s) => s.status === 'sending');
    if (step) step.status = happened ? 'done' : 'todo';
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

  /** Works even while paused: it only ever stops things. */
  const cancel = async (episode, actor) => {
    const notes = [];
    for (const job of jobs(episode)) {
      if (job.state === 'published' && !(job.data.publishAt > now())) { notes.push(`${job.platform}: already public. Remove it by hand on the platform.`); continue; }
      if (job.data.publishAt > now()) {
        await adapters[job.platform].unschedule(context(job));
        delete job.data.publishAt;
        notes.push(`${job.platform}: schedule removed, video left private.`);
      } else if (touched(job)) notes.push(`${job.platform}: stopped. Check what is already on the platform.`);
      settle(job, 'cancelled', notes.at(-1) ?? '');
    }
    service.revoke(episode, actor, 'cancelled');
    run("UPDATE episodes SET decision = 'cancelled', note = ? WHERE id = ?", notes.join(' '), episode);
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
