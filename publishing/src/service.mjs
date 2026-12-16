// Submission, approval and every other decision a person makes. Publishing itself is in publisher.mjs.
import {copyFileSync, mkdirSync, existsSync} from 'node:fs';
import path from 'node:path';
import {PLATFORMS, assetPath, draftManifest, fingerprint, loadManifest, manifestPath, problems, saveManifest, unanswered} from './manifest.mjs';
import {fileHash, refuse, token, sha256} from './util.mjs';

const HOUR = 3600_000;
export const APPROVAL_HOURS = 72;
export const LINK_HOURS = 48;

export const createService = (store, {notifiers = {}, baseUrl = () => 'http://127.0.0.1:4310'} = {}) => {
  const {get, all, run, audit, now} = store;

  const episode = (id) => get('SELECT * FROM episodes WHERE id = ?', id) ?? refuse(`Unknown episode: ${id}`);
  const versionOf = (id, version) => {
    const row = get('SELECT * FROM versions WHERE episode = ? AND version = ?', id, version);
    return row && {version, manifest: JSON.parse(row.manifest), files: JSON.parse(row.files)};
  };
  const snapshotFile = (version, relative) => path.join(store.home, 'snapshots', version, relative);
  const jobs = (id) => all('SELECT * FROM jobs WHERE episode = ?', id).map((j) => ({...j, steps: JSON.parse(j.steps), data: JSON.parse(j.data)}));
  const touched = (job) => job.steps.some((s) => ['done', 'manual_done', 'sending'].includes(s.status));
  const approval = (id) => get('SELECT * FROM approvals WHERE episode = ? AND revoked IS NULL ORDER BY id DESC LIMIT 1', id);

  const revoke = (id, actor, reason) => {
    const a = approval(id);
    if (!a) return;
    run('UPDATE approvals SET revoked = ?, reason = ? WHERE episode = ? AND revoked IS NULL', now(), reason, id);
    audit(actor, 'approval_revoked', id, a.version, reason);
  };
  /** Jobs that have sent nothing are dropped. Jobs that have sent something stay, blocked, for a person to look at. */
  const stopJobs = (id, reason) => {
    for (const job of jobs(id)) {
      if (!touched(job)) run('DELETE FROM jobs WHERE episode = ? AND platform = ?', id, job.platform);
      else if (!['published', 'cancelled'].includes(job.state)) run('UPDATE jobs SET state = ?, error = ? WHERE episode = ? AND platform = ?', 'blocked', reason, id, job.platform);
    }
  };

  const snapshot = (folder, fp) => {
    for (const [relative, hash] of Object.entries(fp.files)) {
      const target = snapshotFile(fp.version, relative);
      if (existsSync(target) && fileHash(target) === hash) continue;
      mkdirSync(path.dirname(target), {recursive: true});
      copyFileSync(assetPath(folder, relative), target);
      if (fileHash(target) !== hash) refuse(`${relative} changed while it was being copied. Try again.`);
    }
  };

  /** Records the episode's current content as the version awaiting a decision. */
  const submit = async (folder, actor = 'agent') => {
    folder = path.resolve(folder);
    if (!existsSync(manifestPath(folder))) saveManifest(folder, draftManifest(folder));
    const manifest = loadManifest(folder);
    const bad = problems(manifest);
    if (bad.length) refuse(bad.join('; '));
    const id = manifest.episode;
    const known = get('SELECT * FROM episodes WHERE id = ?', id);
    if (known && known.source !== folder) refuse(`Another folder already uses the episode id "${id}"`);
    const fp = fingerprint(folder, manifest);
    if (known?.version === fp.version) return {id, version: fp.version, unchanged: true};
    snapshot(folder, fp);
    run('INSERT OR IGNORE INTO versions VALUES (?,?,?,?,?)', id, fp.version, JSON.stringify(manifest), JSON.stringify(fp.files), now());
    revoke(id, actor, 'content changed');
    stopJobs(id, 'Content changed after this was sent');
    run('INSERT INTO episodes VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET version = excluded.version, decision = excluded.decision, note = excluded.note', id, folder, fp.version, 'awaiting_approval', '');
    audit(actor, 'submitted', id, fp.version);
    await notify(id, fp.version);
    return {id, version: fp.version};
  };

  const notify = async (id, version) => {
    const {manifest} = versionOf(id, version);
    const secret = token();
    run('INSERT INTO links VALUES (?,?,?)', sha256(secret), id, now() + LINK_HOURS * HOUR);
    const message = {subject: `Ready for review: ${manifest.title}`, text: `Open the review page (sign-in required, link expires in ${LINK_HOURS} hours):\n${baseUrl()}/l/${secret}\n\nOpening this link approves nothing.`};
    for (const name of manifest.preferences?.notify ?? []) {
      try {
        if (!notifiers[name]) refuse(`Notifier "${name}" is not available`);
        await notifiers[name].send(message);
        audit('system', 'notified', id, version, name);
      } catch (error) { audit('system', 'notify_failed', id, version, `${name}: ${error.message}`); }
    }
  };

  /** True when the files on disk still match this version. */
  const unchanged = (id, version) => {
    try { return fingerprint(episode(id).source).version === version; } catch { return false; }
  };

  const approve = async (id, version, actor, platforms) => {
    const e = episode(id);
    if (e.version !== version) refuse('This page is out of date. Review the latest version.');
    if (!unchanged(id, version)) {
      revoke(id, 'system', 'content changed');
      await submit(e.source, 'system');
      refuse('The content changed since it was submitted. Review the new version.');
    }
    if (e.decision !== 'awaiting_approval' && status(id) !== 'approval_expired') refuse(`This episode is not awaiting approval (${e.decision}).`);
    const {manifest} = versionOf(id, version);
    const missing = unanswered(manifest);
    if (missing.length) refuse(`Answer these first: ${missing.join(', ')}`);
    const chosen = PLATFORMS.filter((p) => platforms.includes(p) && manifest.platforms[p]?.enabled);
    if (!chosen.length) refuse('Choose at least one platform.');
    for (const p of chosen) {
      const at = manifest.platforms[p].scheduleAt;
      if (at && Date.parse(at) <= now()) refuse(`${p}: the schedule time has passed.`);
      const old = jobs(id).find((j) => j.platform === p);
      if (old && touched(old)) refuse(`${p}: something was already sent for this episode. Nothing will be sent again; finish it by hand.`);
    }
    run('INSERT INTO approvals (episode, version, actor, at, expires, platforms) VALUES (?,?,?,?,?,?)', id, version, actor, now(), now() + APPROVAL_HOURS * HOUR, JSON.stringify(chosen));
    for (const p of chosen) {
      run('INSERT OR REPLACE INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)', id, p, version, 'queued', '[]', '{}', 0, now(), 0, '');
    }
    run('UPDATE episodes SET decision = ? WHERE id = ?', 'approved', id);
    audit(actor, 'approved', id, version, chosen.join(','));
  };

  const decide = (decision) => (id, actor, note = '') => {
    const e = episode(id);
    if (jobs(id).some(touched)) refuse('Something was already sent. Use cancel instead.');
    revoke(id, actor, decision);
    stopJobs(id, decision);
    run('UPDATE episodes SET decision = ?, note = ? WHERE id = ?', decision, note, id);
    audit(actor, decision, id, e.version, note);
  };

  /** Changes text and settings from the review page. Always produces a new version that needs a new approval. */
  const edit = async (id, version, actor, change) => {
    const e = episode(id);
    if (e.version !== version || !unchanged(id, version)) refuse('This page is out of date. Reload and try again.');
    const next = loadManifest(e.source);
    change(next);
    const bad = problems(next);
    if (bad.length) refuse(bad.join('; '));
    saveManifest(e.source, next);
    return submit(e.source, actor);
  };

  const status = (id) => {
    const e = episode(id);
    if (e.decision !== 'approved') return e.decision;
    const states = jobs(id).map((j) => j.state);
    const a = approval(id);
    if (a && now() > a.expires && jobs(id).every((j) => !touched(j)) && states.some((s) => s !== 'published')) return 'approval_expired';
    if (states.includes('outcome_unknown')) return 'outcome_unknown';
    if (states.length && states.every((s) => s === 'published')) return 'published';
    if (states.some((s) => ['failed', 'needs_reconnect', 'blocked'].includes(s))) return states.includes('published') ? 'partly_published' : 'failed';
    if (jobs(id).some(touched) || states.includes('manual_pending')) return 'publishing';
    return 'approved';
  };

  const paused = () => store.setting('paused') === '1';
  const setPaused = (value, actor) => { store.setting('paused', value ? '1' : '0'); audit(actor, value ? 'paused' : 'resumed'); };

  return {store, episode, versionOf, snapshotFile, jobs, touched, approval, revoke, unchanged, submit, approve, edit, status, paused, setPaused,
    reject: decide('rejected'), requestChanges: decide('changes_requested'),
    list: () => all('SELECT id FROM episodes ORDER BY id').map((r) => ({id: r.id, status: status(r.id)}))};
};
