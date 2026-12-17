// Local state in SQLite, with a chained audit log.
import {chmodSync, existsSync, mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {canonical, redact, sha256} from './util.mjs';

export const openStore = (home, now = Date.now) => {
  mkdirSync(home, {recursive: true, mode: 0o700});
  chmodSync(home, 0o700);
  // If the data folder is ever placed inside a project, Git still ignores everything in it.
  if (!existsSync(path.join(home, '.gitignore'))) writeFileSync(path.join(home, '.gitignore'), '*\n');
  const db = new DatabaseSync(path.join(home, 'state.db'));
  chmodSync(path.join(home, 'state.db'), 0o600);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS episodes (id TEXT PRIMARY KEY, source TEXT, version TEXT, decision TEXT, note TEXT);
    CREATE TABLE IF NOT EXISTS versions (episode TEXT, version TEXT, manifest TEXT, files TEXT, created INTEGER, PRIMARY KEY (episode, version));
    CREATE TABLE IF NOT EXISTS approvals (id INTEGER PRIMARY KEY, episode TEXT, version TEXT, actor TEXT, at INTEGER, expires INTEGER, platforms TEXT, revoked INTEGER, reason TEXT);
    CREATE TABLE IF NOT EXISTS jobs (episode TEXT, platform TEXT, version TEXT, state TEXT, steps TEXT, data TEXT, attempts INTEGER, next_at INTEGER, lease INTEGER, error TEXT, owner TEXT, PRIMARY KEY (episode, platform));
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, csrf TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS links (hash TEXT PRIMARY KEY, episode TEXT, expires INTEGER);
    CREATE TABLE IF NOT EXISTS audit (seq INTEGER PRIMARY KEY, at INTEGER, actor TEXT, action TEXT, episode TEXT, version TEXT, detail TEXT, prev TEXT, hash TEXT);
  `);
  try { db.exec('ALTER TABLE jobs ADD COLUMN owner TEXT'); } catch { /* already there */ }
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);

  let depth = 0;
  /** All or nothing, and no other process can write in between. May be nested. */
  const tx = (work) => {
    const name = `s${depth}`;
    db.exec(depth ? `SAVEPOINT ${name}` : 'BEGIN IMMEDIATE');
    depth++;
    try {
      const result = work();
      depth--;
      db.exec(depth ? `RELEASE ${name}` : 'COMMIT');
      return result;
    } catch (error) {
      depth--;
      db.exec(depth ? `ROLLBACK TO ${name}; RELEASE ${name}` : 'ROLLBACK');
      throw error;
    }
  };

  const link = (e) => sha256(canonical([e.at, e.actor, e.action, e.episode, e.version, e.detail, e.prev]));
  const audit = (actor, action, episode = '', version = '', detail = '') => tx(() => {
    const e = {at: now(), actor, action, episode, version, detail: redact(detail), prev: get('SELECT hash FROM audit ORDER BY seq DESC LIMIT 1')?.hash ?? ''};
    run('INSERT INTO audit (at, actor, action, episode, version, detail, prev, hash) VALUES (?,?,?,?,?,?,?,?)', e.at, actor, action, episode, version, e.detail, e.prev, link(e));
  });
  /** Detects edited or removed entries. It cannot detect entries cut off the end. */
  const verifyAudit = () => {
    let prev = '';
    for (const e of all('SELECT * FROM audit ORDER BY seq')) {
      if (e.prev !== prev || e.hash !== link(e)) return false;
      prev = e.hash;
    }
    return true;
  };
  const setting = (key, value) => value === undefined
    ? get('SELECT value FROM settings WHERE key = ?', key)?.value
    : run('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
  return {db, get, all, run, tx, audit, verifyAudit, setting, home, now, close: () => db.close()};
};
