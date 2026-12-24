// What a service open to other people needs before it takes its first request: `doctor --hosted`. It fails closed: a
// check that cannot be made counts as failed. No request is sent anywhere, and no setting's value is printed.
import {execFile} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {clamavScan, findClamscan} from '../../engine/assets/screen.mjs';
import {freeBytes, limitsFromEnv, REMOTE_LIMITS} from '../../engine/limits.mjs';

const MAX_SIGNATURE_AGE_DAYS = 7;
const MIN_HOSTED_FREE_BYTES = 10e9;
/** The harmless file every scanner reports as a test virus, assembled here so that no file in the source is one. */
const eicar = () => ['X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR', 'STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'].join('-');

const output = (run, binary, args) => new Promise((resolve, reject) => run(binary, args, {timeout: 60_000}, (error, stdout) => (error ? reject(error) : resolve(String(stdout)))));

const scanner = async (add, {env, run, now}) => {
  const binary = findClamscan(env);
  const install = 'install ClamAV, run freshclam, and see docs/HOSTED_READINESS.md';
  add('malware scanner', !!binary, binary ? 'clamscan found' : 'clamscan was not found, so every upload would be refused', install);
  if (!binary) return;
  try {
    // "ClamAV 1.4.1/27500/Mon Dec 22 09:00:00 2026"; without a database only the first part is printed.
    const date = Date.parse((await output(run, binary, ['--version'])).trim().split('/')[2] ?? '');
    const age = Math.floor((now - date) / 86_400_000);
    add('scanner signatures', age <= MAX_SIGNATURE_AGE_DAYS, Number.isFinite(age) ? `${age} day(s) old` : 'no signature database',
      'run freshclam now and on a schedule');
  } catch (error) {
    add('scanner signatures', false, `could not be read: ${error.code ?? error.message}`, install);
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'df-scan-'));
  try {
    const scan = clamavScan({binary, run});
    const bad = path.join(dir, 'test-signature.txt'), good = path.join(dir, 'plain.txt');
    writeFileSync(bad, eicar());
    writeFileSync(good, 'an ordinary file\n');
    const [flagged, passed] = [await scan(bad), await scan(good)];
    add('scanner self-test', !flagged.allowed && passed.allowed, !flagged.allowed && passed.allowed ? 'the test file is refused and a plain file passes'
      : flagged.allowed ? 'the standard test file was passed as clean' : 'a plain file was refused', install);
  } catch (error) {
    add('scanner self-test', false, `the scanner did not finish: ${String(error.message).slice(0, 200)}`, install);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
};

const interfaces = async (add, {env, hostModule}) => {
  const rest = (env.DF_MODE || env.DRISHYAFORGE_MODE) === 'hosted', mcp = env.DF_MCP_MODE === 'remote';
  if (!rest && !mcp) {
    add('sign-in', false, 'neither a hosted REST API nor a remote MCP server is configured', 'set DF_MODE=hosted or DF_MCP_MODE=remote (docs/REST_API.md, docs/MCP.md)');
    return;
  }
  if (rest) {
    try {
      if (!hostModule) throw new Error('give the module that supplies sign-in and entitlements with --host-module <file>');
      const loaded = await import(pathToFileURL(path.resolve(hostModule)).href);
      const {configure} = await import('../../api/server.mjs');
      await configure(env, {hosted: loaded.hosted ?? loaded.default});
      add('REST sign-in', true, 'authentication, tenants, entitlements, secure cookies and allowed hosts are supplied; sign-in itself is not exercised');
      add('REST session secret', Buffer.byteLength(env.DF_CSRF_SECRET ?? '') >= 32, env.DF_CSRF_SECRET ? 'DF_CSRF_SECRET is set' : 'sessions would end at every restart and differ between instances', 'set DF_CSRF_SECRET to 32 or more random characters');
    } catch (error) {
      add('REST sign-in', false, String(error.message).slice(0, 300), 'see docs/REST_API.md');
    }
  }
  if (mcp) {
    try {
      const {configureHttp} = await import('../../mcp/http.mjs');
      configureHttp(env);
      add('MCP sign-in', true, 'issuer, keys, audience, proxy and allowed hosts are set; the issuer is not contacted');
      add('MCP link secret', !!env.DF_MCP_LINK_SECRET, env.DF_MCP_LINK_SECRET ? 'DF_MCP_LINK_SECRET is set' : 'file links would stop working at every restart', 'set DF_MCP_LINK_SECRET to 32 or more random characters');
    } catch (error) {
      add('MCP sign-in', false, String(error.message).slice(0, 300), 'see docs/MCP.md');
    }
  }
};

export const hostedReadiness = async ({env = process.env, run = execFile, hostModule, now = Date.now(), free = freeBytes} = {}) => {
  const checks = [];
  const add = (name, ok, detail, remedy) => checks.push({group: 'hosted', name, state: ok ? 'ok' : 'missing', detail, ...(ok || !remedy ? {} : {remedy})});
  await scanner(add, {env, run, now});
  await interfaces(add, {env, hostModule});

  const limits = limitsFromEnv(env, REMOTE_LIMITS);
  const off = Object.entries(limits).filter(([, value]) => !value).map(([key]) => key);
  add('quotas', !off.length, off.length ? `switched off: ${off.join(', ')}` : 'storage per project and tenant, and renders at once, are limited',
    'remove the 0 from DRISHYAFORGE_PROJECT_QUOTA_BYTES, DRISHYAFORGE_TENANT_QUOTA_BYTES and DRISHYAFORGE_MAX_RENDERS');

  const dir = env.DF_MCP_TENANTS_DIR || env.DRISHYAFORGE_WORKSPACE || tmpdir();
  const left = free(dir);
  add('disk for tenants', left !== null && left >= MIN_HOSTED_FREE_BYTES, left === null ? 'free space could not be read (does the folder exist?)' : `${(left / 1e9).toFixed(1)} GB free`, 'create the folder and keep at least 10 GB free');

  // With consent set, customers could otherwise spend the operator's money with no credit check.
  const spends = !!env.DRISHYAFORGE_MEDIA_CONSENT;
  add('paid services', !spends || env.DRISHYAFORGE_BILLING_REQUIRED === 'yes', !spends ? 'consent is not set, so nothing paid is called'
    : env.DRISHYAFORGE_BILLING_REQUIRED === 'yes' ? 'charged calls need the billing hook' : 'consent is set without a required billing hook',
  'set DRISHYAFORGE_BILLING_REQUIRED=yes (docs/PROVIDERS.md) or remove DRISHYAFORGE_MEDIA_CONSENT');
  return checks;
};
