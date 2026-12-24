// The real command lines behind the bundled FFmpeg and ffprobe. Fakes elsewhere accept any arguments, so these run the
// installed tools: only their version and ability lists, never any media.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {detectFilters} from '../engine/audio/ffmpeg-mix.mjs';
import {bundledFfprobe} from '../engine/media/probe.mjs';
import {ffmpeg} from '../engine/render/heavy.mjs';
import {root} from '../scripts/lib/workspace.mjs';

// CI installs the engine, so there a missing install is a failure and not a reason to skip.
const skip = !process.env.CI && !existsSync(path.join(root, 'node_modules/@remotion/cli')) && 'the engine is not installed';

test('the doctor finds the bundled FFmpeg and reads its abilities', {skip, timeout: 120_000}, async (t) => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'df-doctor-'));
  t.after(() => rmSync(workspace, {recursive: true, force: true}));
  // It exits with 1 when anything else on this computer is not ready, so only its report is read.
  const out = await new Promise((resolve) => execFile(process.execPath, [fileURLToPath(new URL('../scripts/doctor.mjs', import.meta.url)), '--json'],
    {env: {...process.env, DRISHYAFORGE_WORKSPACE: workspace}}, (_error, stdout) => resolve(stdout)));
  const found = (name) => JSON.parse(out).checks.find((c) => c.name === name);
  assert.equal(found('FFmpeg (bundled)')?.state, 'ok');
  assert.match(found('FFmpeg (bundled)').detail, /^ffmpeg version /);
  assert.equal(found('FFmpeg encoders')?.state, 'ok');
  // What is listed differs by system: either all are named as offered, or the missing ones, never the basic two.
  assert.doesNotMatch(found('FFmpeg filters').detail, /not offered by this build:.*(amix|loudnorm)/);
});

test("the renderer's FFmpeg and ffprobe runners call those programs", {skip, timeout: 120_000}, async () => {
  assert.match((await ffmpeg(['-version'])).stdout, /^ffmpeg version /);
  assert.equal((await detectFilters(ffmpeg)).detected, true);
  assert.match(await bundledFfprobe(['-version']), /^ffprobe version /);
});
