// The benchmark harness over a fake renderer: results file, failed rows and comparison. Nothing is rendered.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {defaultConcurrency, hostMeter, memoryLimit} from '../engine/render/resources.mjs';
import {benchToFile, compareBench} from '../scripts/bench/timeline-bench.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const temp = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-bench-test-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
};
/** Stands for the browser and FFmpeg; `fail` makes drawing fail. */
const fake = ({fail = false} = {}) => ({
  engineHash: () => 'engine', creditsFor: () => 'credits\n',
  ffmpeg: async (args) => { if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'joined'); return {stderr: ''}; },
  createRenderer: async () => ({
    picture: async ({output}) => { if (fail) throw new Error('no browser'); writeFileSync(output, 'segment'); },
    audio: async ({output}) => writeFileSync(output, 'sound'), still: async ({output}) => writeFileSync(output, 'still'), close: async () => {},
  }),
});

test('each row is measured and saved in a machine-readable file', async (t) => {
  const file = path.join(temp(t), 'out', 'results.json');
  const result = await benchToFile(file, {minutes: [1], formats: ['portrait'], deps: fake()});
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), JSON.parse(JSON.stringify(result)));
  assert.equal(result.schemaVersion, 1);
  assert.ok(result.machine.cpus > 0 && result.machine.memoryBytes > 0 && result.finishedAt);
  assert.deepEqual(result.rows.map((r) => r.scenario), ['cold', 'warm', 'one-line', 'one-shot']);
  for (const row of result.rows) {
    assert.ok(row.wallMs >= 0 && row.outputBytes > 0 && row.cacheBytes > 0 && row.minAvailableMemoryBytes > 0, row.scenario);
    assert.ok('childPeakRssBytes' in row && 'minFreeDiskBytes' in row);
  }
});

test('a failed render is a row, the next length is still tried, and comparison calls it a regression', async (t) => {
  const dir = temp(t);
  const bad = await benchToFile(path.join(dir, 'bad.json'), {minutes: [1, 3], deps: fake({fail: true})});
  assert.deepEqual(bad.rows.map((r) => [r.minutes, r.scenario, /no browser/.test(r.error)]), [[1, 'cold', true], [3, 'cold', true]]);
  const row = {minutes: 1, scenario: 'cold', formats: ['landscape'], wallMs: 10_000, outputBytes: 5e6};
  const before = {machine: {cpus: 8}, voice: false, rows: [row, {...row, scenario: 'warm'}]};
  const result = compareBench(before, {machine: {cpus: 4}, voice: false, rows: [{...row, wallMs: 13_000}]});
  assert.equal(result.comparable, false);
  assert.deepEqual(result.differs, ['cpus']);
  assert.deepEqual(result.regressions.map((r) => [r.row, r.reason]), [['1 min cold landscape', 'worse'], ['1 min warm landscape', 'not measured']]);
  assert.deepEqual(compareBench(before, before).regressions, []);
  // Within the threshold, or too small to matter, is not reported.
  assert.deepEqual(compareBench({rows: [{...row, wallMs: 100}]}, {rows: [{...row, wallMs: 900}]}).regressions, []);
});

test('the command prints a plan and compares files; bad input is refused', (t) => {
  const dir = temp(t), file = path.join(dir, 'a.json');
  writeFileSync(file, JSON.stringify({rows: [{minutes: 1, scenario: 'cold', formats: ['landscape'], wallMs: 1000}]}));
  const run = (...args) => spawnSync(process.execPath, [path.join(root, 'bin', 'drishyaforge.mjs'), 'bench', ...args], {encoding: 'utf8', env: {...process.env, DRISHYAFORGE_WORKSPACE: dir}});
  assert.match(run('--minutes', '1,15').stdout, /Plan only/);
  const same = run('compare', file, file);
  assert.equal(same.status, 0, same.stderr);
  assert.equal(run('--formats', 'sideways').status, 2);
  assert.equal(run('--minutes').status, 2);
});

test('a container limit bounds the memory used to choose concurrency', () => {
  assert.equal(memoryLimit({total: 64e9, limit: 4e9}), 4e9);
  assert.equal(memoryLimit({total: 16e9, limit: 0}), 16e9);
  assert.equal(memoryLimit({total: 16e9, limit: 1.8e19}), 16e9);
  assert.equal(defaultConcurrency({cpus: 16, memory: memoryLimit({total: 64e9, limit: 5 * 2 ** 30})}), 2);
  const values = [500, 300, 400], meter = hostMeter({dir: '.', intervalMs: 60_000, available: () => values.shift() ?? null, free: () => null});
  meter.sample();
  assert.deepEqual(meter.stop(), {minAvailableMemoryBytes: 300, minFreeDiskBytes: null});
});
