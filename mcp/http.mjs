// Streamable HTTP transport for MCP, stateless: every POST stands alone and is answered with JSON. There are no
// sessions and no server-initiated stream, so GET and DELETE answer 405. Local mode listens on loopback only;
// remote mode refuses to start without token verification and the settings below. See docs/MCP.md.
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {createAudit} from '../api/audit.mjs';
import {guardResponse} from '../api/guard-response.mjs';
import {drain, SECURITY_HEADERS, sendJson} from '../api/http.mjs';
import {redactCosts} from '../engine/costs.mjs';
import {createVerifier, tenantKey} from './auth.mjs';
import {handleMessage, isRequest, PROTOCOL_VERSIONS, rpcError} from './protocol.mjs';
import {SCOPES, scopeFor} from './remote-tools.mjs';

const LOOPBACK = ['127.0.0.1', 'localhost', '::1'];
const METADATA = '/.well-known/oauth-protected-resource';
const LOCAL_IDENTITY = {tenant: 'local', subject: 'local', scopes: SCOPES};

const list = (value) => String(value ?? '').split(',').map((v) => v.trim()).filter(Boolean);
const positive = (value, fallback) => (Number(value) > 0 ? Number(value) : fallback);
const loopbackUrl = (url) => ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
const url = (value, name) => {
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error(`${name} must be a URL; refusing to start`); }
  if (parsed.protocol !== 'https:' && !loopbackUrl(parsed)) throw new Error(`${name} must use https; refusing to start`);
  return parsed;
};

/** Settings from the environment, or an error that stops the server. */
export const configureHttp = (env = process.env) => {
  const mode = env.DF_MCP_MODE || 'local';
  if (!['local', 'remote'].includes(mode)) throw new Error('DF_MCP_MODE must be local or remote');
  const config = {
    mode, host: env.DF_MCP_HOST || '127.0.0.1', port: env.DF_MCP_PORT === '0' ? 0 : positive(env.DF_MCP_PORT, 4318),
    allowedOrigins: list(env.DF_MCP_ALLOWED_ORIGINS), allowedHosts: list(env.DF_MCP_ALLOWED_HOSTS).map((h) => h.toLowerCase()),
    limits: {
      bodyBytes: positive(env.DF_MCP_MAX_BODY_KB, 1024) * 1024,
      perMinute: positive(env.DF_MCP_RATE_PER_MINUTE, 120),
      tenantConcurrency: positive(env.DF_MCP_TENANT_CONCURRENCY, 4),
      concurrency: positive(env.DF_MCP_CONCURRENCY, 32),
      activeJobs: positive(env.DF_MCP_MAX_ACTIVE_JOBS, 2),
    },
  };
  if (config.allowedOrigins.includes('*')) throw new Error('list each allowed origin; "*" is refused');
  if (mode === 'local') {
    if (!LOOPBACK.includes(config.host)) throw new Error('local mode only listens on 127.0.0.1, localhost or ::1');
    return {...config, allowedHosts: []};
  }
  const need = (name) => env[name] || (() => { throw new Error(`remote mode needs ${name}; refusing to start`); })();
  const issuer = need('DF_MCP_ISSUER');
  url(issuer, 'DF_MCP_ISSUER');
  const resource = url(need('DF_MCP_RESOURCE_URL'), 'DF_MCP_RESOURCE_URL');
  const jwksUri = need('DF_MCP_JWKS_URI');
  url(jwksUri, 'DF_MCP_JWKS_URI');
  if (env.DF_MCP_TRUSTED_PROXY !== '1') throw new Error('remote mode must sit behind an HTTPS proxy: set DF_MCP_TRUSTED_PROXY=1; refusing to start');
  if (!config.allowedHosts.length) throw new Error('remote mode needs DF_MCP_ALLOWED_HOSTS; refusing to start');
  const linkSecret = env.DF_MCP_LINK_SECRET || randomBytes(32).toString('hex');
  if (Buffer.byteLength(linkSecret) < 32) throw new Error('DF_MCP_LINK_SECRET needs at least 32 characters; refusing to start');
  // `sub` claim values of the operator's own accounts, which alone may see provider costs.
  const costAdmins = list(env.DF_MCP_COST_ADMINS).map((subject) => tenantKey(issuer, subject));
  return {...config, costAdmins, linkSecret, maxUploadBytes: positive(env.DF_MCP_MAX_UPLOAD_MB, 512) * 1024 ** 2, issuer, jwksUri, resource: resource.href, path: resource.pathname, tenantClaim: env.DF_MCP_TENANT_CLAIM || 'sub', tenantsDir: need('DF_MCP_TENANTS_DIR')};
};

/** `limit` calls a minute per key, refilled steadily. */
export const createLimiter = (perMinute, now = Date.now) => {
  const buckets = new Map();
  return (key) => {
    const at = now();
    const bucket = buckets.get(key) ?? {tokens: perMinute, at};
    bucket.tokens = Math.min(perMinute, bucket.tokens + ((at - bucket.at) / 60_000) * perMinute);
    bucket.at = at;
    if (buckets.size > 10_000) buckets.clear();
    buckets.set(key, bucket);
    if (bucket.tokens < 1) return false;
    bucket.tokens -= 1;
    return true;
  };
};

const readBody = async (req, maxBytes) => {
  if (Number(req.headers['content-length']) > maxBytes) return null;
  const chunks = [];
  let size = 0;
  // Events rather than for-await: leaving a for-await loop early destroys the socket before the answer is sent.
  return new Promise((resolve, reject) => {
    const take = (chunk) => {
      if ((size += chunk.length) > maxBytes) { req.off('data', take); resolve(null); } else chunks.push(chunk);
    };
    req.on('data', take).once('end', () => resolve(Buffer.concat(chunks).toString('utf8'))).once('error', reject);
  });
};

/**
 * `tools` are protocol-ready definitions. `contextFor(identity, {signal})` returns what a tool runs against, which is
 * how tenants are kept apart. `files(context)` answers the signed file routes and returns false for other paths.
 * In remote mode a `files` handler other than the built-in one is filtered for provider costs (api/guard-response.mjs).
 */
export const createMcpHttpServer = (config, {tools, contextFor, instructions, serverInfo = {name: 'drishyaforge', version: '0.1.0-alpha'}, clean, files, verifier, fetchKeys, isCostAdmin, audit = createAudit()}) => {
  const remote = config.mode === 'remote';
  const verify = remote ? verifier ?? createVerifier({issuer: config.issuer, audience: config.resource, jwksUri: config.jwksUri, tenantClaim: config.tenantClaim, ...(fetchKeys ? {fetchKeys} : {})}) : null;
  const endpoint = remote ? config.path : '/mcp';
  const allowedRate = createLimiter(config.limits.perMinute);
  const busy = new Map();
  let total = 0;
  const inflight = new Map(); // `subject request-id` → controllers, so that a cancel notification reaches its call
  const metadataUrl = remote ? new URL(`${METADATA}${endpoint === '/' ? '' : endpoint}`, config.resource).href : '';

  const refuse = async (req, res, status, code, message, headers = {}) => {
    if (!(await drain(req, config.limits.bodyBytes * 2))) { res.setHeader('Connection', 'close'); req.resume(); }
    for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
    sendJson(res, status, {error: {code, message}});
  };

  const handle = async (req, res) => {
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(key, value);
    const port = server.address().port;
    const hosts = remote ? config.allowedHosts : LOOPBACK.map((h) => `${h.includes(':') ? `[${h}]` : h}:${port}`);
    if (!hosts.includes(String(req.headers.host ?? '').toLowerCase())) return refuse(req, res, 421, 'BAD_HOST', 'unknown host name');
    // Only a browser sends Origin; a page that is not listed may not reach this server, even on loopback.
    if (req.headers.origin !== undefined && !config.allowedOrigins.includes(req.headers.origin)) return refuse(req, res, 403, 'BAD_ORIGIN', 'this origin is not allowed');
    const {pathname} = new URL(req.url, 'http://mcp.invalid');
    if (remote && req.method === 'GET' && (pathname === METADATA || pathname === `${METADATA}${endpoint}`)) {
      return sendJson(res, 200, {resource: config.resource, authorization_servers: [config.issuer], scopes_supported: SCOPES, bearer_methods_supported: ['header']});
    }
    if (files && await files({req, res: remote && !files.filtersCosts ? guardResponse(res) : res, pathname, refuse})) return undefined;
    if (pathname !== endpoint) return refuse(req, res, 404, 'NOT_FOUND', 'no such endpoint');

    let identity = LOCAL_IDENTITY;
    if (remote) {
      const token = /^Bearer ([\w.~+/=-]+)$/i.exec(req.headers.authorization ?? '')?.[1];
      const challenge = (extra = '') => ({'WWW-Authenticate': `Bearer resource_metadata="${metadataUrl}"${extra}`});
      if (!token) return refuse(req, res, 401, 'UNAUTHENTICATED', 'a bearer token is required', challenge());
      try {
        identity = await verify(token);
      } catch (error) {
        audit({action: 'auth', outcome: 'denied', reason: error.name === 'AuthError' ? error.message : 'verification failed'});
        return refuse(req, res, 401, 'UNAUTHENTICATED', 'the token was not accepted', challenge(', error="invalid_token"'));
      }
    }
    if (req.method !== 'POST') return refuse(req, res, 405, 'METHOD_NOT_ALLOWED', 'this server is stateless: use POST', {Allow: 'POST'});
    if (!allowedRate(`${identity.tenant} ${identity.subject}`)) return refuse(req, res, 429, 'RATE_LIMITED', 'too many requests', {'Retry-After': '10'});
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return refuse(req, res, 415, 'UNSUPPORTED_TYPE', 'send application/json');
    if (!/application\/json|\*\/\*/.test(req.headers.accept ?? '')) return refuse(req, res, 406, 'NOT_ACCEPTABLE', 'accept application/json');
    const version = req.headers['mcp-protocol-version'];
    if (version !== undefined && !PROTOCOL_VERSIONS.includes(version)) return refuse(req, res, 400, 'BAD_VERSION', `supported protocol versions: ${PROTOCOL_VERSIONS.join(', ')}`);

    const text = await readBody(req, config.limits.bodyBytes);
    if (text === null) return refuse(req, res, 413, 'PAYLOAD_TOO_LARGE', 'the request is too large');
    let message;
    try { message = JSON.parse(text, (key, v) => { if (key === '__proto__') throw new Error('forbidden key'); return v; }); } catch { return sendJson(res, 400, rpcError(null, -32700, 'parse error')); }
    // Batches were removed from the protocol, and would slip past the rate and concurrency limits.
    if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0') return sendJson(res, 400, rpcError(null, -32600, 'send one JSON-RPC message'));

    const scoped = tools.filter((t) => identity.scopes.includes(scopeFor(t)));
    const called = message.method === 'tools/call' ? tools.find((t) => t.name === message.params?.name) : undefined;
    if (called && !scoped.includes(called)) {
      audit({action: called.name, outcome: 'denied', reason: 'insufficient_scope', ...identity});
      return refuse(req, res, 403, 'FORBIDDEN', `this call needs the scope ${scopeFor(called)}`, {'WWW-Authenticate': `Bearer error="insufficient_scope", scope="${scopeFor(called)}", resource_metadata="${metadataUrl}"`});
    }

    if (!isRequest(message)) {
      if (message.method === 'notifications/cancelled') {
        const found = inflight.get(`${identity.subject} ${JSON.stringify(message.params?.requestId)}`);
        if (found?.size === 1) [...found][0].abort(); // ambiguous ids cancel nothing
      }
      res.writeHead(202, {'Content-Length': 0});
      return res.end();
    }

    const running = busy.get(identity.tenant) ?? 0;
    if (running >= config.limits.tenantConcurrency || total >= config.limits.concurrency) return refuse(req, res, 429, 'BUSY', 'too many calls at once', {'Retry-After': '1'});
    busy.set(identity.tenant, running + 1);
    total += 1;
    const controller = new AbortController();
    const key = `${identity.subject} ${JSON.stringify(message.id)}`;
    const set = inflight.get(key) ?? new Set();
    inflight.set(key, set.add(controller));
    const gone = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', gone);
    try {
      // Decided here from the server's settings; nothing the client sends, and no other claim, grants it.
      const costAdmin = !remote || config.costAdmins?.includes(identity.subject) === true || await isCostAdmin?.(identity) === true;
      const context = {...await contextFor(identity, {signal: controller.signal}), identity: {...identity, costAdmin}};
      const shown = costAdmin ? clean : (value) => redactCosts(clean ? clean(value) : value);
      const response = await handleMessage(message, {tools: scoped, context, instructions, serverInfo, clean: shown});
      if (called) audit({action: called.name, outcome: response.result?.isError || response.error ? 'error' : 'ok', ...identity});
      if (!res.destroyed) sendJson(res, 200, response);
    } finally {
      set.delete(controller);
      if (!set.size) inflight.delete(key);
      total -= 1;
      if (busy.get(identity.tenant) <= 1) busy.delete(identity.tenant); else busy.set(identity.tenant, busy.get(identity.tenant) - 1);
    }
    return undefined;
  };

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error(String(error?.stack ?? error));
      if (res.headersSent) res.destroy();
      else sendJson(res, 500, {error: {code: 'INTERNAL', message: 'something went wrong on the server'}});
    });
  });
  server.headersTimeout = 15_000;
  server.requestTimeout = 10 * 60_000;
  server.maxConnections = 256;
  return server;
};
