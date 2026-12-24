// Process-tree figures from what Linux, macOS and Windows report, from fixtures; no media and no real listing needed.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {descendants, parseCimCsv, parseProcStat, parsePs, processSource, treeMeter, withTree} from '../engine/render/resources.mjs';
import {recordUsage, usageSummary} from '../engine/usage.mjs';

const stat = (pid, ppid, utime, stime, pages) => `${pid} (chrome (renderer)) S ${ppid} 1 1 0 -1 4194560 10 0 0 0 ${utime} ${stime} 0 0 20 0 1 0 100 1000000 ${pages} 18446744073709551615`;
const PS = `    1     0   12345   1:02.50
  100     1    2048   0:00.10
  101   100    4096 1-02:03:04.00
garbage line
`;
const CIM = `\uFEFF"ProcessId","ParentProcessId","KernelModeTime","UserModeTime","WorkingSetSize"\r
"100","4","10000000","5000000","1048576"\r
"101","100","","",""\r
"0","0","1","1","1"\r
`;

test('each system\'s listing is read', () => {
  assert.deepEqual(parseProcStat(stat(12, 7, 30, 5, 3)), {pid: 12, ppid: 7, cpuMs: 350, rssBytes: 12288});
  assert.equal(parseProcStat('nonsense'), null);
  assert.deepEqual(parsePs(PS), [
    {pid: 1, ppid: 0, cpuMs: 62500, rssBytes: 12345 * 1024},
    {pid: 100, ppid: 1, cpuMs: 100, rssBytes: 2048 * 1024},
    {pid: 101, ppid: 100, cpuMs: 93784000, rssBytes: 4096 * 1024},
  ]);
  assert.deepEqual(parseCimCsv(CIM), [{pid: 100, ppid: 4, cpuMs: 1500, rssBytes: 1048576}, {pid: 101, ppid: 100, cpuMs: 0, rssBytes: 0}]);
  assert.deepEqual(parseCimCsv('Access denied'), []);
});

test('each system has a source and the lister itself is left out', async () => {
  const linux = processSource('linux', {list: () => ['1', 'self', '9', '10'], read: (pid) => { if (pid === '10') throw new Error('gone'); return stat(Number(pid), 0, 1, 0, 1); }});
  assert.deepEqual((await linux.rows()).rows.map((r) => r.pid), [1, 9]);
  for (const [platform, output, name] of [['darwin', PS, 'ps'], ['win32', CIM, 'powershell-cim']]) {
    const source = processSource(platform, {exec: async () => ({stdout: output, pid: 101})});
    const {rows, skip} = await source.rows();
    assert.equal(source.name, name);
    assert.equal(skip, 101);
    assert.ok(!descendants(rows, platform === 'darwin' ? 1 : 4, skip).some((r) => r.pid === 101));
  }
  assert.equal(processSource('sunos'), null);
});

test('time is summed across samples and memory is the largest seen at once', async () => {
  const row = (pid, ppid, cpuMs, rssBytes) => ({pid, ppid, cpuMs, rssBytes});
  const listings = [
    [row(2, 1, 500, 10)], // running before the work began: only what it adds counts
    [row(2, 1, 700, 20), row(3, 2, 100, 30), row(9, 8, 999, 999)],
    [row(2, 1, 700, 5), row(3, 2, 50, 5)], // the number 3 now belongs to another process
  ];
  const meter = treeMeter({root: 1, intervalMs: 60_000, source: {name: 'fixture', rows: async () => ({rows: listings.shift()})}});
  await meter.sample();
  await meter.sample();
  await meter.sample();
  assert.deepEqual(meter.stop(), {childCpuMs: 200 + 100 + 50, childPeakRssBytes: 50, childSource: 'fixture', childSamples: 3});
});

test('a system that cannot be asked gives nulls and is not asked forever', async () => {
  let asked = 0;
  const meter = treeMeter({intervalMs: 1, source: {name: 'broken', rows: async () => { asked++; throw new Error('denied'); }}});
  for (let i = 0; i < 6; i++) await meter.sample();
  assert.equal(asked, 3);
  assert.deepEqual(meter.stop(), {childCpuMs: null, childPeakRssBytes: null, childSource: null, childSamples: 0});
  assert.equal(treeMeter({source: null}).stop().childCpuMs, null);
});

test('the larger of the kernel total and the samples is reported, with where it came from', () => {
  const tree = {childCpuMs: 80, childPeakRssBytes: 5, childSource: 'proc', childSamples: 2};
  assert.equal(withTree({childCpuMs: 100}, tree).childCpuSource, '/proc/self/stat');
  assert.deepEqual([withTree({childCpuMs: null}, tree).childCpuMs, withTree({childCpuMs: null}, tree).childCpuSource], [80, 'proc']);
});

test('one render\'s outside calls are told apart from the project\'s', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-usage-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  recordUsage(dir, {kind: 'narration', provider: 'mock', estimatedUsd: 1});
  recordUsage(dir, {kind: 'narration', provider: 'mock', estimatedUsd: 2, renderId: 'job-1'});
  assert.equal(usageSummary(dir).byKind.narration.estimatedUsd, 3);
  assert.equal(usageSummary(dir, {renderId: 'job-1'}).byKind.narration.estimatedUsd, 2);
  assert.equal(usageSummary(dir, {renderId: 'job-2'}), undefined);
});
