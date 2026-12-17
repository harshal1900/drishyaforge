// Private review server. Listens on this computer only. Reading pages never changes anything.
import {createReadStream, statSync} from 'node:fs';
import {createServer} from 'node:http';
import {randomBytes, scryptSync, timingSafeEqual} from 'node:crypto';
import path from 'node:path';
import {assetList, loadManifest} from './manifest.mjs';
import {LIVE_BANNER, MOCK_BANNER, episodePage, layout, listPage, loginPage, esc} from './pages.mjs';
import {pipeline} from 'node:stream';
import {Refused, redact, sha256, token} from './util.mjs';

const SESSION_MS = 12 * 3600_000;
export const MIN_PASSPHRASE = 12;

export const setPassphrase = (store, passphrase) => {
  if (passphrase.length < MIN_PASSPHRASE) throw new Refused(`Use at least ${MIN_PASSPHRASE} characters.`);
  const salt = randomBytes(16);
  store.setting('passphrase', `${salt.toString('hex')}:${scryptSync(passphrase, salt, 32).toString('hex')}`);
  store.run('DELETE FROM sessions');
  store.audit('owner', 'passphrase_set');
};
const checkPassphrase = (store, passphrase) => {
  const [salt, hash] = (store.setting('passphrase') ?? '').split(':');
  return Boolean(hash) && timingSafeEqual(scryptSync(passphrase, Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'));
};

const same = (a, b) => { const [x, y] = [Buffer.from(String(a)), Buffer.from(String(b))]; return x.length === y.length && timingSafeEqual(x, y); };

const TYPES = {'.mp4': 'video/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.srt': 'text/plain; charset=utf-8'};

export const startServer = async ({app, port = 4310, tick = 3000}) => {
  const {store, service, publisher} = app;
  let failures = 0;
  let lockedUntil = 0;
  let hosts = [];

  const send = (res, status, html, headers = {}) => {
    res.writeHead(status, {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'same-origin', 'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; media-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      ...headers,
    });
    res.end(app.mode === 'live-private' ? String(html).replace(MOCK_BANNER, LIVE_BANNER) : html);
  };
  const redirect = (res, to, headers = {}) => { res.writeHead(303, {location: to, ...headers}); res.end(); };
  const session = (req) => {
    const value = /(?:^|;\s*)df=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
    return value && store.get('SELECT * FROM sessions WHERE hash = ? AND expires > ?', sha256(value), store.now());
  };
  const body = async (req) => {
    let text = '';
    for await (const chunk of req) { text += chunk; if (text.length > 200_000) throw new Refused('Too much data.'); }
    return new URLSearchParams(text);
  };
  const safeNext = (next) => (/^\/(e\/[a-z0-9-]+)?$/.test(next ?? '') ? next : '/');

  const showEpisode = (res, id, csrf, message = '', code = 200) => {
    const e = service.episode(id);
    const {manifest} = service.versionOf(id, e.version);
    const stale = !service.unchanged(id, e.version);
    let current = manifest;
    try { current = stale ? manifest : loadManifest(e.source); } catch {}
    send(res, code, episodePage({
      id, csrf, message, stale, manifest, current, version: e.version, note: e.note, status: service.status(id), approval: service.approval(id),
      jobs: service.jobs(id), now: store.now(), paused: service.paused(), plan: publisher.plan(id), zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      audit: store.all('SELECT * FROM audit WHERE episode = ? ORDER BY seq DESC LIMIT 30', id),
    }));
  };

  const serveAsset = (req, res, id, version, file) => {
    const found = service.versionOf(id, version);
    if (!found || !assetList(found.manifest).includes(file)) return send(res, 404, layout('Not found', 'Not found.'));
    const target = service.snapshotFile(version, file);
    const {size} = statSync(target);
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    let [start, end] = [0, size - 1];
    if (range && (range[1] || range[2])) {
      start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      if (range[1] && range[2]) end = Math.min(end, Number(range[2]));
    }
    if (start > end) { res.writeHead(416, {'content-range': `bytes */${size}`}); return res.end(); }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(range ? 206 : 200, {
      'content-type': TYPES[ext] ?? 'application/octet-stream', 'content-length': end - start + 1, 'accept-ranges': 'bytes', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
      ...(range ? {'content-range': `bytes ${start}-${end}/${size}`} : {}),
      ...(ext === '.srt' || ext === '.mp4' && !req.headers.range ? {'content-disposition': `attachment; filename="${path.basename(file).replace(/[^\w.-]/g, '_')}"`} : {}),
    });
    pipeline(createReadStream(target, {start, end}), res, () => {});
  };

  const applyEdit = (m, data) => {
    const text = (name) => (data.get(name) ?? '').replace(/\r\n/g, '\n').trim();
    for (const key of Object.keys(m.disclosures)) if (data.has(`d.${key}`)) m.disclosures[key] = data.get(`d.${key}`) === 'yes';
    for (const [p, c] of Object.entries(m.platforms)) {
      c.enabled = data.has(`${p}.enabled`);
      c.video = text(`${p}.video`) || c.video;
      c.thumbnail = text(`${p}.thumbnail`) || null;
      const at = text(`${p}.scheduleAt`);
      // The form shows minutes only, so keep the stored value unless the person changed it.
      const shown = c.scheduleAt ? new Date(c.scheduleAt) : null;
      if (!at) c.scheduleAt = null;
      else if (!shown || new Date(at).getTime() !== Math.floor(shown.getTime() / 60000) * 60000) {
        if (Number.isNaN(Date.parse(at))) throw new Refused('That schedule time is not a date.');
        c.scheduleAt = new Date(at).toISOString();
      }
    }
    const {youtube: y, linkedin: l} = m.platforms;
    Object.assign(y, {title: text('youtube.title'), description: text('youtube.description'), comment: text('youtube.comment'), visibility: text('youtube.visibility'), tags: text('youtube.tags').split(',').map((t) => t.trim()).filter(Boolean)});
    Object.assign(l, {text: text('linkedin.text'), comment: text('linkedin.comment')});
  };

  const actions = {
    approve: (id, data) => service.approve(id, data.get('version'), 'owner', data.getAll('platform')),
    reject: (id) => service.reject(id, 'owner'),
    revise: (id, data) => service.requestChanges(id, 'owner', (data.get('note') ?? '').slice(0, 2000)),
    edit: (id, data) => service.edit(id, data.get('version'), 'owner', (m) => applyEdit(m, data)),
    refresh: (id) => service.submit(service.episode(id).source, 'owner'),
    cancel: (id) => publisher.cancel(id, 'owner'),
    tick: (id, data) => publisher.tick(id, data.get('platform'), data.get('step'), 'owner'),
    resolve: (id, data) => publisher.resolve(id, data.get('platform'), data.get('happened') === 'yes', 'owner', (data.get('externalId') ?? '').trim()),
    retry: (id, data) => publisher.retry(id, data.get('platform'), 'owner'),
  };

  const handle = async (req, res) => {
    // Refusing unknown host names stops other websites from reaching this server through DNS tricks.
    if (!hosts.includes(req.headers.host)) return send(res, 421, 'Wrong host.');
    const url = new URL(req.url, 'http://local');
    const parts = url.pathname.split('/').filter(Boolean);
    const s = session(req);
    if (req.method === 'POST' && req.headers.origin !== `http://${req.headers.host}`) return send(res, 403, 'Refused: request did not come from this page.');

    if (url.pathname === '/login') {
      if (req.method === 'GET') return send(res, 200, loginPage(safeNext(url.searchParams.get('next'))));
      if (req.method !== 'POST') return send(res, 405, 'Method not allowed.');
      const data = await body(req);
      const next = safeNext(data.get('next'));
      if (!store.setting('passphrase')) return send(res, 403, loginPage(next, 'No passphrase is set. Run "set-passphrase" in a terminal first.'));
      if (store.now() < lockedUntil) return send(res, 429, loginPage(next, 'Too many wrong attempts. Wait a minute.'));
      if (!checkPassphrase(store, data.get('passphrase') ?? '')) {
        if (++failures >= 5) { lockedUntil = store.now() + 60_000; failures = 0; }
        store.audit('unknown', 'sign_in_failed');
        return send(res, 401, loginPage(next, 'Wrong passphrase.'));
      }
      failures = 0;
      const value = token();
      store.run('INSERT INTO sessions VALUES (?,?,?)', sha256(value), token(), store.now() + SESSION_MS);
      store.audit('owner', 'signed_in');
      return redirect(res, next, {'set-cookie': `df=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}`});
    }

    // Notification links only lead to a page, which still asks for sign-in.
    if (req.method === 'GET' && parts[0] === 'l') {
      const link = store.get('SELECT * FROM links WHERE hash = ?', sha256(parts[1] ?? ''));
      if (!link || link.expires < store.now()) return send(res, 410, layout('Link expired', '<p>This link has expired. <a href="/">Open the review page</a>.</p>'));
      return redirect(res, s ? `/e/${link.episode}` : `/login?next=/e/${link.episode}`);
    }
    if (!s) return req.method === 'GET' ? redirect(res, `/login?next=${encodeURIComponent(safeNext(url.pathname))}`) : send(res, 401, 'Sign in first.');

    if (req.method === 'GET') {
      if (!parts.length) return send(res, 200, listPage({episodes: service.list(), paused: service.paused(), csrf: s.csrf, auditOk: store.verifyAudit()}));
      if (parts[0] === 'e' && parts.length === 2) return showEpisode(res, parts[1], s.csrf);
      if (parts[0] === 'asset' && parts.length === 3) return serveAsset(req, res, parts[1], parts[2], url.searchParams.get('f'));
      return send(res, 404, layout('Not found', 'Not found.'));
    }
    if (req.method !== 'POST') return send(res, 405, 'Method not allowed.');
    const data = await body(req);
    if (!same(data.get('csrf'), s.csrf)) return send(res, 403, 'Refused: the form has expired. Reload the page.');
    if (url.pathname === '/logout') { store.run('DELETE FROM sessions WHERE hash = ?', s.hash); return redirect(res, '/login'); }
    if (url.pathname === '/pause' || url.pathname === '/resume') { service.setPaused(url.pathname === '/pause', 'owner'); return redirect(res, '/'); }
    if (parts[0] === 'e' && parts.length === 3 && Object.hasOwn(actions, parts[2])) {
      try {
        await actions[parts[2]](parts[1], data);
      } catch (error) {
        return showEpisode(res, parts[1], s.csrf, redact(error.message), 409);
      }
      return redirect(res, `/e/${parts[1]}`);
    }
    return send(res, 404, 'Not found.');
  };

  const server = createServer((req, res) => handle(req, res).catch((error) => {
    if (!res.headersSent) send(res, error instanceof Refused ? 400 : 500, layout('Problem', `<p>${esc(error instanceof Refused ? error.message : 'Something went wrong. See the terminal.')}</p>`));
    if (!(error instanceof Refused)) console.error(redact(error.stack ?? error));
  }));
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  const actual = server.address().port;
  hosts = [`127.0.0.1:${actual}`, `localhost:${actual}`];
  let busy = false;
  const timer = tick && setInterval(() => {
    if (busy) return;
    busy = true;
    publisher.runDue().catch((e) => console.error(e)).finally(() => { busy = false; });
  }, tick);
  return {url: `http://127.0.0.1:${actual}`, close: () => new Promise((resolve) => { clearInterval(timer); server.closeAllConnections(); server.close(resolve); })};
};
