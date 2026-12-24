// The ClamAV backend with a fake runner: no scanner is started and no media is made.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {screeningFromEnv} from '../engine/assets/screen.mjs';
import {createEngine} from '../engine/index.mjs';

const temp = (t) => { const dir = mkdtempSync(path.join(os.tmpdir(), 'df-screen-')); t.after(() => rmSync(dir, {recursive: true, force: true})); return dir; };

test('availability is reported honestly and strict or mistyped modes refuse when there is no scanner', async (t) => {
  const none = {PATH: temp(t)};
  assert.equal(screeningFromEnv(none).scan, undefined);
  assert.equal(screeningFromEnv({...none, DRISHYAFORGE_SCAN: 'clamav'}).scan, undefined);
  for (const mode of ['strict', 'stritc']) {
    const {scan, report} = screeningFromEnv({...none, DRISHYAFORGE_SCAN: mode});
    assert.deepEqual([report.mode, report.available], ['strict', false]);
    assert.equal((await scan('x')).allowed, false);
  }
});

test('only a clean exit is allowed', async (t) => {
  const dir = temp(t), file = path.join(dir, 'a.txt');
  writeFileSync(file, 'x');
  writeFileSync(path.join(dir, process.platform === 'win32' ? 'clamscan.exe' : 'clamscan'), '', {mode: 0o755});
  let code = 0, seen;
  const run = (binary, args, options, done) => { seen = [binary, args]; done(code === 0 ? null : {code}); };
  const {scan, report} = screeningFromEnv({PATH: dir, DRISHYAFORGE_SCAN: 'strict'}, {run});
  assert.equal(report.available, true);
  assert.deepEqual(await scan(file), {allowed: true});
  assert.equal(seen[1].at(-1), file);
  code = 1;
  assert.equal((await scan(file)).allowed, false);
  for (code of [2, 'ENOENT', null]) await assert.rejects(scan(file), /did not finish/);
});

test('strict mode reaches engine imports', async (t) => {
  const dir = temp(t), before = {...process.env};
  t.after(() => { for (const k of ['DRISHYAFORGE_SCAN', 'DRISHYAFORGE_CLAMSCAN']) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; } });
  Object.assign(process.env, {DRISHYAFORGE_SCAN: 'strict', DRISHYAFORGE_CLAMSCAN: path.join(dir, 'absent')});
  const engine = createEngine({dir: path.join(dir, 'projects')});
  const {id} = engine.createProject({name: 'p'});
  const file = path.join(dir, 'notes.txt');
  writeFileSync(file, 'words');
  await assert.rejects(engine.importAsset(id, file), {code: 'FILE_REFUSED'});
});
