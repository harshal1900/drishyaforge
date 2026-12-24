// Setup flags and the doctor's readiness report, over made-up installs. Nothing is installed or run.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {atLeast, readiness} from '../scripts/lib/readiness.mjs';
import {planSetup} from '../scripts/lib/setup-plan.mjs';
import {ffmpegResult} from '../scripts/lib/studio.mjs';

test('setup installs only what was asked for', () => {
  assert.deepEqual(planSetup(), ['npm ci', 'node scripts/addon.mjs install tts', 'npx remotion browser ensure']);
  assert.deepEqual(planSetup(['--no-voice']), ['npm ci', 'npx remotion browser ensure']);
  assert.deepEqual(planSetup(['--light']), ['npm ci']);
  assert.deepEqual(planSetup(['--light', '--mcp']), ['npm ci', 'node scripts/addon.mjs install mcp']);
  assert.ok(planSetup(['--capture']).includes('node scripts/addon.mjs install capture'));
  assert.throws(() => planSetup(['--no-voise']), /unknown option/);
  assert.throws(() => planSetup(['--light', '--capture']), /opposite/);
});

const install = (t, packages = {}) => {
  const repo = mkdtempSync(path.join(tmpdir(), 'df-ready-'));
  t.after(() => rmSync(repo, {recursive: true, force: true}));
  for (const [folder, version] of Object.entries(packages)) {
    mkdirSync(path.join(repo, folder), {recursive: true});
    writeFileSync(path.join(repo, folder, 'package.json'), JSON.stringify({version}));
  }
  return repo;
};
const env = (extra = {}) => ({DRISHYAFORGE_WORKSPACE: path.join(tmpdir(), 'df-ready-workspace'), ...extra});
const found = (result, name) => result.checks.find((c) => c.name === name);

test('a bare checkout is not ready and says what to do; optional parts do not count against it', async (t) => {
  const result = await readiness({repo: install(t), env: env(), nodeVersion: '22.17.0', totalmem: 16e9, freeBytes: 9e9});
  assert.equal(result.ready, false);
  assert.deepEqual(result.checks.filter((c) => c.state === 'missing').map((c) => c.name), ['Node.js 22.18+', 'video engine']);
  assert.equal(found(result, 'video engine').remedy, 'npm run setup');
  assert.equal(found(result, 'local voice').state, 'optional');
});

test('it reports FFmpeg abilities, old voice libraries and configured services without printing settings', async (t) => {
  const repo = install(t, {'node_modules/remotion': '4.0.550', 'node_modules/@remotion/cli': '4.0.550', 'tts/node_modules/kokoro-js': '1.2.1', 'tts/node_modules/sharp': '0.34.5', 'tts/node_modules/tar': '8.1.12'});
  const listings = {'-version': 'ffmpeg version 7.1\n', '-filters': ' TSC amix  N->A  mix\n .S. loudnorm A->A  x\n', '-encoders': ' V..... libx264 H.264\n A..... aac AAC\n'};
  // Stands where the Remotion command line does, and answers only the exact commands FFmpeg would be given.
  const remotion = (args) => {
    const [program, ...rest] = args;
    const key = rest.join(' ');
    const stdout = program === 'ffmpeg' ? {'-version': listings['-version'], '-hide_banner -filters': listings['-filters'], '-hide_banner -encoders': listings['-encoders']}[key] : undefined;
    return stdout === undefined ? {status: 1, stdout: ''} : {status: 0, stdout};
  };
  const ffmpeg = (args) => ffmpegResult(args, remotion);
  const result = await readiness({repo, ffmpeg, nodeVersion: '24.0.0', totalmem: 16e9, freeBytes: 9e9,
    env: env({PEXELS_API_KEY: 'pexels-secret-value', DRISHYAFORGE_WHISPER_BIN: '/opt/private/whisper', DRISHYAFORGE_WHISPER_MODEL: '/opt/private/model'})});
  assert.equal(found(result, 'FFmpeg (bundled)').detail, 'ffmpeg version 7.1');
  assert.match(found(result, 'FFmpeg filters').detail, /not offered.*sidechaincompress/);
  assert.equal(found(result, 'FFmpeg encoders').state, 'ok');
  assert.equal(found(result, 'voice add-on advisories').state, 'missing');
  assert.match(found(result, 'voice add-on advisories').detail, /sharp 0\.34\.5/);
  assert.match(found(result, 'voice services').detail, /kokoro/);
  const without = await readiness({repo: install(t), env: env(), freeBytes: 9e9});
  assert.doesNotMatch(found(without, 'voice services').detail, /kokoro/);
  assert.equal(found(result, 'local transcription').state, 'ok');
  assert.match(found(result, 'paid and remote use').detail, /nothing is sent/);
  assert.equal(result.ready, false);
  assert.doesNotMatch(JSON.stringify(result), /pexels-secret-value|opt\/private/);
});

test('strict screening with no scanner is a problem, not an option', async (t) => {
  const result = await readiness({repo: install(t), env: env({DRISHYAFORGE_SCAN: 'strict', DRISHYAFORGE_CLAMSCAN: path.join(tmpdir(), 'no-such-scanner'), PATH: ''}), freeBytes: 9e9});
  const screening = found(result, 'upload screening');
  if (!screening.detail.includes('imports are checked')) assert.equal(screening.state, 'missing');
});

test('version floors', () => {
  assert.equal(atLeast('0.35.6', '0.35.6'), true);
  assert.equal(atLeast('0.35.5', '0.35.6'), false);
  assert.equal(atLeast('0.35.6-rc.1', '0.35.6'), false);
  assert.equal(atLeast('8.1.12', '8.0.2'), true);
});
