// The post-render inspector and the benchmark's plan. The probe and FFmpeg are replaced; no media is made.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {render} from '../engine/render/index.mjs';
import {inspectRender, overall, parseSilence} from '../engine/render/qa.mjs';
import {emptyDocument} from '../engine/schema.mjs';
import {runBench} from '../scripts/bench/timeline-bench.mjs';

const temp = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-qa-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
};
const png = (width, height) => {
  const data = Buffer.alloc(24);
  data.write('\x89PNG', 'latin1');
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
};
const doc = {...emptyDocument(), timeline: {fps: 25, scenes: [{id: 'a', duration: 2, layers: [], narration: [{id: 'n', text: 'Hi', assetId: 'v'}]}]}};
const probed = (over = {}) => ({
  format: {duration: '2.000000'}, chapters: [],
  streams: [{codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, r_frame_rate: '25/1', nb_read_packets: '50', duration: '2.0', ...over}, {codec_type: 'audio', codec_name: 'aac', duration: '2.02'}],
});
const loud = (i, tp) => `[Parsed_loudnorm]\n{"input_i": "${i}", "input_tp": "${tp}", "input_lra": "3", "input_thresh": "-26", "target_offset": "0"}`;

const inspect = async (t, {probe = async () => probed(), log = loud(-16, -1.5), tamper} = {}) => {
  const dir = temp(t);
  const contents = {'video-landscape.mp4': 'video', 'poster-landscape.png': png(1920, 1080), 'captions.srt': '1\n00:00:00,000 --> 00:00:01,500\nHi\n'};
  const artifacts = Object.entries(contents).map(([name, data]) => {
    writeFileSync(path.join(dir, name), data);
    return {name, sha256: createHash('sha256').update(data).digest('hex')};
  });
  if (tamper) writeFileSync(path.join(dir, 'video-landscape.mp4'), 'other');
  const manifest = {documentHash: 'sha256:d', engine: 'e', quality: 'final', formats: ['landscape'], fps: 25, frames: 50, seconds: 2, chapterMarks: 0,
    output: {landscape: {width: 1920, height: 1080}}, assets: [{id: 'v', rights: {status: 'owned'}}], warnings: []};
  return inspectRender({outDir: dir, doc, manifest, artifacts, revision: 3, probe, ffmpeg: probe && (async () => ({stderr: log}))});
};
const failing = (report) => report.checks.filter((c) => c.status !== 'pass').map((c) => `${c.id}:${c.status}`);

test('a sound render passes and the report names what it looked at', async (t) => {
  const report = await inspect(t);
  assert.deepEqual(failing(report), []);
  assert.deepEqual([report.status, report.revision, report.documentHash, report.files.length], ['pass', 3, 'sha256:d', 3]);
});

test('wrong size, frames, peak, silence and changed files are reported with a remedy', async (t) => {
  const report = await inspect(t, {probe: async () => probed({width: 1280, nb_read_packets: '49'}), log: `${loud(-23, 0.4)}\nsilence_duration: 7.5`, tamper: true});
  assert.equal(report.status, 'fail');
  for (const id of ['file-hashes:fail', 'frame-size:fail', 'frame-count:fail', 'true-peak:fail', 'loudness:warn']) assert.ok(failing(report).includes(id), `${id} in ${failing(report)}`);
  assert.ok(report.checks.filter((c) => c.status !== 'pass').every((c) => c.remedy));
  assert.deepEqual(parseSilence('silence_duration: 7.5'), [7.5]);
});

test('a check that cannot run is never a pass', async (t) => {
  for (const probe of [null, async () => { throw new Error('no ffprobe'); }]) assert.equal((await inspect(t, {probe})).status, 'incomplete');
  assert.equal(overall([{status: 'warn'}, {status: 'not-run'}]), 'incomplete');
});

const fakes = {
  engineHash: () => 'engine', creditsFor: () => 'credits\n',
  ffmpeg: async (args) => { if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'joined'); return {stderr: ''}; },
  createRenderer: async () => ({
    picture: async ({output}) => writeFileSync(output, 'segment'),
    audio: async ({output}) => writeFileSync(output, 'sound'), still: async ({output}) => writeFileSync(output, 'still'), close: async () => {},
  }),
};

test('a render writes its report, and the benchmark reuses what did not change', async (t) => {
  const dir = temp(t);
  const artifacts = await render({projectDir: dir, doc: {...doc, timeline: {fps: 25, scenes: [{id: 'a', duration: 1, layers: []}]}}, revision: 2, formats: ['landscape'], outDir: path.join(dir, 'out')}, fakes);
  assert.equal(artifacts.at(-1).name, 'qa.json');
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'out/qa.json'), 'utf8')).revision, 2);
  const rows = await runBench({minutes: [1], deps: fakes});
  assert.deepEqual(rows.map((r) => [r.scenario, r.segments - r.reused]), [['cold', 10], ['warm', 0], ['one-line', 1], ['one-shot', 1]]);
});

test('a silent video whose only sound is an extra track fails, and warnings are readable', async (t) => {
  const silent = '{"input_i":"-inf","input_tp":"-inf","input_lra":"0","input_thresh":"-70","target_offset":"inf"}';
  const report = async (muted) => inspectRender({outDir: temp(t), artifacts: [], doc: {...doc, timeline: {fps: 25, scenes: []}, audio: {music: [], sfx: [], tracks: [{id: 't', kind: 'ambience', assetId: 'r', muted}]}},
    manifest: {formats: ['landscape'], fps: 25, frames: 50, seconds: 2, output: {landscape: {width: 1920, height: 1080}}, assets: [], warnings: [{code: 'NARRATION_MOVED', message: 'line "n" starts later'}, 'plain']},
    probe: async () => ({streams: []}), ffmpeg: async () => ({stderr: silent})});
  const status = (r) => r.checks.find((c) => c.id === 'loudness').status;
  const first = await report(false);
  assert.equal(status(first), 'fail');
  assert.equal(status(await report(true)), 'pass');
  assert.deepEqual(first.checks.filter((c) => c.id.startsWith('render-warning')).map((c) => c.detail), ['NARRATION_MOVED: line "n" starts later', 'plain']);
});
