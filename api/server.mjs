#!/usr/bin/env node
// DrishyaForge REST API (/api/v1) over the engine. Binds to loopback by default. See docs/REST_API.md.
// Hosted mode refuses to start unless the embedding application supplies sign-in, tenants and entitlements.
import {createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {requireScanning} from '../engine/assets/screen.mjs';
import {createEngine} from '../engine/index.mjs';
import {redactCosts} from '../engine/costs.mjs';
import {sweepAtStart} from '../engine/recovery.mjs';
import {EngineError} from '../engine/schema.mjs';
import {handleApi} from './api.mjs';
import {createAudit} from './audit.mjs';
import {guardResponse} from './guard-response.mjs';
import {drain, fail, SECURITY_HEADERS, sendJson} from './http.mjs';
import {defaultModules} from './modules.mjs';

const STATIC = {'/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/app.css': ['app.css', 'text/css; charset=utf-8']};
const LOOPBACK = ['127.0.0.1', 'localhost', '::1'];
const STATUS = {
  NOT_FOUND: 404, REVISION_CONFLICT: 409, STALE_APPROVAL: 409, NOTHING_TO_APPROVE: 409, APPROVAL_REQUIRED: 409, CONTINUITY_ERROR: 409, CONSENT_REQUIRED: 409,
  UNAUTHENTICATED: 401, FORBIDDEN: 403, QUOTA_EXCEEDED: 402, NOT_ENTITLED: 403, RATE_LIMITED: 429, PAYLOAD_TOO_LARGE: 413, UNSUPPORTED_TYPE: 415, BAD_MEDIA: 415,
  BUSY: 429, DISK_FULL: 507, PLANNER_FAILED: 502, UNAVAILABLE: 501,
};
const WRITERS = ['owner', 'admin', 'editor'];

const positive = (value, fallback) => (Number(value) > 0 ? Number(value) : fallback);
const equal = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
/** Absolute paths stay on the server. */
const scrub = (message) => String(message).replace(/(?:[A-Za-z]:)?(?:[\\/][^\s\\/'"]+){2,}/g, '<path>').slice(0, 1000);

/** Settings from the environment, or an error that stops the server. `hosted` is supplied by the embedding application. */
export const configure = async (env = process.env, {hosted} = {}) => {
  const mode = env.DF_MODE || env.DRISHYAFORGE_MODE || 'local';
  if (!['local', 'hosted'].includes(mode)) throw new Error('DF_MODE must be local or hosted');
  const host = env.DF_HOST || '127.0.0.1';
  const config = {
    mode, host, port: env.DF_PORT === '0' ? 0 : positive(env.DF_PORT, 4317), env,
    limits: {maxUploadBytes: positive(env.DF_MAX_UPLOAD_MB, 2048) * 1024 ** 2, maxActiveJobs: positive(env.DF_MAX_ACTIVE_JOBS, 2)},
    csrfKey: env.DF_CSRF_SECRET || randomBytes(32).toString('hex'),
    allowedHosts: (env.DF_ALLOWED_HOSTS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean),
    hosted: null,
  };
  if (mode === 'local') {
    // Local mode has no sign-in, so it must never listen beyond this machine.
    if (!LOOPBACK.includes(host)) throw new Error('local mode only listens on 127.0.0.1, localhost or ::1');
    config.allowedHosts = [];
    return config;
  }
  if (typeof hosted?.authenticate !== 'function' || typeof hosted.engineFor !== 'function') throw new Error('hosted mode needs authenticate() and engineFor(); refusing to start');
  if (!hosted.entitlements) throw new Error('hosted mode needs entitlements; refusing to start');
  if (hosted.secureCookies !== true) throw new Error('hosted mode needs secure cookies (HTTPS); refusing to start');
  if (!config.allowedHosts.length) throw new Error('hosted mode needs DF_ALLOWED_HOSTS; refusing to start');
  return {...config, hosted};
};

/**
 * `uiDir` serves a client application's built files from this origin. `extension(context)` answers paths under
 * /api/x/ after the same host, sign-in and CSRF checks; returning undefined means "not found". It must do its
 * own role checks for anything more than reading or editing projects.
 * `webhook(context)` answers paths under /api/hooks/ for machine callers. No sign-in, session or CSRF check is
 * made there, so it must verify each request itself (for example a signature over the raw body) and bound its size.
 * In hosted mode both are filtered for provider costs, whether they return a value or write `res` (guard-response.mjs);
 * only a cost administrator gets the real response from `extension`.
 */
export const createApiServer = (config, {engine, modules = defaultModules(), uiDir, extension, webhook} = {}) => {
  const {hosted, limits, csrfKey} = config;
  sweepAtStart(config.env);
  const localEngine = hosted ? null : engine ?? createEngine();
  const audit = hosted?.audit ?? createAudit();
  const sign = (...parts) => createHmac('sha256', csrfKey).update(parts.join('\0')).digest('base64url');

  const server = createServer(async (req, res) => {
    try {
      for (const [key, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(key, value);
      // Filtered until a cost administrator is recognised, so no error or callback answer goes out unfiltered.
      if (hosted) res.redact = redactCosts;
      const port = server.address().port;
      const hostHeader = String(req.headers.host ?? '').toLowerCase();
      const allowed = hosted ? config.allowedHosts : LOOPBACK.map((h) => `${h.includes(':') ? `[${h}]` : h}:${port}`);
      // A name that resolves here but is not ours is a DNS rebinding attempt.
      if (!allowed.includes(hostHeader)) return sendJson(res, 421, {error: {code: 'BAD_HOST', message: 'unknown host name'}});
      const url = new URL(req.url, 'http://studio.invalid');
      const cookieName = `df_sid_${port}`;
      const cookie = String(req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1) ?? '';
      const [random, mac] = cookie.split('.');
      let sid = random && mac && equal(mac, sign('sid', random)) ? random : null;
      const issue = () => {
        sid = randomBytes(18).toString('base64url');
        res.setHeader('Set-Cookie', `${cookieName}=${sid}.${sign('sid', sid)}; Path=/; HttpOnly; SameSite=Strict${hosted ? '; Secure' : ''}`);
      };

      if (!url.pathname.startsWith('/api/')) {
        // A client application may serve its own built files from this origin.
        const entry = uiDir && Object.hasOwn(STATIC, url.pathname) && ['GET', 'HEAD'].includes(req.method) ? STATIC[url.pathname] : null;
        if (!entry) fail('NOT_FOUND', 'not found');
        const content = await readFile(path.join(uiDir, entry[0]));
        if (url.pathname === '/' && !sid) issue();
        res.writeHead(200, {'Content-Type': entry[1], 'Content-Length': content.length, 'Cache-Control': 'no-cache'});
        return res.end(req.method === 'HEAD' ? undefined : content);
      }

      if (webhook && url.pathname.startsWith('/api/hooks/')) {
        const out = hosted ? guardResponse(res) : res;
        const result = await webhook({req, res: out, url});
        if (out.headersSent) return undefined;
        if (result === undefined) fail('NOT_FOUND', 'no such endpoint');
        return sendJson(res, 200, result);
      }

      let user = {tenantId: 'local', userId: 'local', role: 'owner'};
      if (hosted) {
        const found = await Promise.resolve().then(() => hosted.authenticate(req)).catch((error) => {
          if (error?.code === 'RATE_LIMITED') throw error; // otherwise a throttled caller is told only to sign in
          return null;
        });
        if (!found?.tenantId || !found.userId) fail('UNAUTHENTICATED', 'sign in to continue');
        user = {tenantId: found.tenantId, userId: found.userId, role: found.role};
      }
      // Who may see provider costs is the server's configuration alone. A tenant's own "admin" role is not enough.
      const costAdmin = !hosted || await Promise.resolve().then(() => hosted.isCostAdmin?.(user)).catch(() => false) === true;
      if (costAdmin) delete res.redact;
      // Who may manage refused files is also the server's configuration alone; by default nobody.
      const quarantineAdmin = !hosted || await Promise.resolve().then(() => hosted.isQuarantineAdmin?.(user)).catch(() => false) === true;
      if (!sid) {
        if (url.pathname !== '/api/v1/session' || req.method !== 'GET') fail('FORBIDDEN', 'reload the page to start a session');
        issue();
      }
      const csrf = sign('csrf', sid, user.tenantId, user.userId);
      const canWrite = WRITERS.includes(user.role);
      if (!['GET', 'HEAD'].includes(req.method)) {
        const origin = `${hosted ? 'https' : 'http'}://${hostHeader}`;
        const site = req.headers['sec-fetch-site'];
        if (req.headers.origin !== origin || (site && site !== 'same-origin') || !equal(req.headers['x-df-csrf'] ?? '', csrf)) fail('FORBIDDEN', 'this request did not come from the page of this application');
        if (!canWrite) fail('FORBIDDEN', 'your role cannot change projects');
      }
      // The tenant comes only from the authenticated identity.
      const tenantEngine = hosted ? await hosted.engineFor(user.tenantId) : localEngine;
      // Hosted uploads come from remote clients, so they are refused unless a scanner clears them.
      // An engine that cannot be told to require a scanner is refused rather than trusted.
      if (hosted) requireScanning(tenantEngine);
      if (extension && url.pathname.startsWith('/api/x/')) {
        const out = costAdmin ? res : guardResponse(res);
        const result = await extension({req, res: out, url, user, csrf, canWrite, engine: tenantEngine});
        if (out.headersSent) return undefined;
        if (result === undefined) fail('NOT_FOUND', 'no such endpoint');
        return sendJson(res, 200, result);
      }
      await handleApi({
        req, res, url, user, csrf, canWrite, modules, limits, env: config.env, mode: config.mode, hosted: !!hosted,
        engine: tenantEngine, quarantineAdmin, audit, costsHidden: !costAdmin, credits: hosted?.credits, entitlements: hosted?.entitlements, startWorkers: hosted?.startWorkers !== false,
        recordDownload: hosted?.recordDownload, billingFor: hosted?.billingFor,
        plan: hosted?.plan && ((projectId, request, options) => hosted.plan(user.tenantId, projectId, request, options)),
      });
    } catch (error) {
      const known = error instanceof EngineError;
      if (!known) console.error(error);
      if (res.headersSent) return res.destroy();
      // Take in what was not read before answering, so the client receives the answer instead of a reset.
      if (!(await drain(req))) { res.setHeader('Connection', 'close'); req.resume(); }
      const code = known ? error.code : 'INTERNAL';
      const status = known ? STATUS[code] ?? 400 : 500;
      sendJson(res, status, {error: {code, message: known ? scrub(error.message) : 'something went wrong on the server', ...(error.details ? {details: error.details.slice(0, 20)} : {})}});
    }
  });
  server.requestTimeout = 30 * 60 * 1000; // large uploads on slow links
  return server;
};

export const start = async (env = process.env, {hosted, ...options} = {}) => {
  const config = await configure(env, {hosted});
  const server = createApiServer(config, options);
  await new Promise((resolve, reject) => server.once('error', reject).listen(config.port, config.host, resolve));
  console.log(`DrishyaForge API (${config.mode}) on http://${config.host.includes(':') ? `[${config.host}]` : config.host}:${server.address().port}/api/v1`);
  return server;
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await start().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
