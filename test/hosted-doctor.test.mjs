// `doctor --hosted` fails closed. The scanner is a fake that checks the arguments ClamAV would be given; nothing is run.
import assert from 'node:assert/strict';
import {chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {findClamscan} from '../engine/assets/screen.mjs';
import {hostedReadiness} from '../scripts/lib/hosted.mjs';

const temp = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-hosted-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
};
const program = (dir, name) => {
  const file = path.join(dir, name);
  writeFileSync(file, 'never run');
  chmodSync(file, 0o755);
  return file;
};
const NOW = Date.parse('Thu Dec 24 12:00:00 2026');
const clamscan = ({date = 'Wed Dec 23 09:00:00 2026', misses = false} = {}) => (binary, args, options, done) => {
  if (args.join(' ') === '--version') return done(null, `ClamAV 1.4.1${date ? `/27500/${date}` : ''}\n`);
  assert.deepEqual(args.slice(0, 2), ['--no-summary', '--infected']);
  const found = !misses && readFileSync(args.at(-1), 'utf8').includes('EICAR');
  done(found ? Object.assign(new Error('found'), {code: 1}) : null, '');
};
const state = (checks) => Object.fromEntries(checks.map((c) => [c.name, c.state]));
const remote = (dir) => ({
  DF_MCP_MODE: 'remote', DF_MCP_ISSUER: 'https://id.example', DF_MCP_RESOURCE_URL: 'https://api.example/mcp', DF_MCP_JWKS_URI: 'https://id.example/keys',
  DF_MCP_TRUSTED_PROXY: '1', DF_MCP_ALLOWED_HOSTS: 'api.example', DF_MCP_TENANTS_DIR: dir, DF_MCP_LINK_SECRET: 'x'.repeat(40),
});

test('with nothing configured it is not ready', async () => {
  const checks = await hostedReadiness({env: {PATH: ''}, free: () => null});
  assert.equal(state(checks)['malware scanner'], 'missing');
  assert.equal(state(checks)['sign-in'], 'missing');
  assert.equal(state(checks)['disk for tenants'], 'missing');
});

test('a configured remote server with a current, working scanner passes, and no value is printed', async (t) => {
  const dir = temp(t), env = {...remote(dir), PATH: '', DRISHYAFORGE_CLAMSCAN: program(dir, 'clamscan')};
  const checks = await hostedReadiness({env, run: clamscan(), now: NOW, free: () => 50e9});
  assert.deepEqual(checks.filter((c) => c.state !== 'ok'), []);
  assert.doesNotMatch(JSON.stringify(checks), /x{40}|id\.example/);
});

test('old or absent signatures, a blind scanner, quotas off and unmetered spending each fail', async (t) => {
  const dir = temp(t), base = {...remote(dir), PATH: '', DRISHYAFORGE_CLAMSCAN: program(dir, 'clamscan')};
  const check = async (env, run = clamscan()) => state(await hostedReadiness({env, run, now: NOW, free: () => 50e9}));
  assert.equal((await check(base, clamscan({date: 'Mon Dec 01 09:00:00 2026'})))['scanner signatures'], 'missing');
  assert.equal((await check(base, clamscan({date: ''})))['scanner signatures'], 'missing');
  assert.equal((await check(base, clamscan({misses: true})))['scanner self-test'], 'missing');
  assert.equal((await check(base, (binary, args, options, done) => done(Object.assign(new Error('broken'), {code: 2}))))['scanner self-test'], 'missing');
  assert.equal((await check({...base, DRISHYAFORGE_TENANT_QUOTA_BYTES: '0'})).quotas, 'missing');
  assert.equal((await check({...base, DRISHYAFORGE_MEDIA_CONSENT: 'send-media-requests'}))['paid services'], 'missing');
  assert.equal((await check({...base, DF_MCP_LINK_SECRET: ''}))['MCP link secret'], 'missing');
  assert.equal((await check({...base, DF_MCP_ISSUER: ''}))['MCP sign-in'], 'missing');
});

test('the hosted REST API needs the module that signs people in', async (t) => {
  const dir = temp(t), env = {DF_MODE: 'hosted', DF_ALLOWED_HOSTS: 'api.example', DF_CSRF_SECRET: 'y'.repeat(40), PATH: ''};
  assert.equal(state(await hostedReadiness({env}))['REST sign-in'], 'missing');
  const host = path.join(dir, 'host.mjs');
  writeFileSync(host, 'export const hosted = {authenticate: () => null, engineFor: () => null, entitlements: {}, secureCookies: true};\n');
  const checks = state(await hostedReadiness({env, hostModule: host}));
  assert.equal(checks['REST sign-in'], 'ok');
  assert.equal(checks['REST session secret'], 'ok');
  writeFileSync(path.join(dir, 'open.mjs'), 'export default {authenticate: () => null, engineFor: () => null};\n');
  assert.equal(state(await hostedReadiness({env, hostModule: path.join(dir, 'open.mjs')}))['REST sign-in'], 'missing');
});

test('Windows installs the scanner as clamscan.exe', (t) => {
  const dir = temp(t), file = program(dir, 'clamscan.exe');
  assert.equal(findClamscan({PATH: dir}, {platform: 'win32'}), file);
});
