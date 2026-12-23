// The manifest says what a render cost: stage time, processor time and memory, and voice takes by service. No media.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {render} from '../engine/render/index.mjs';
import {addNarration} from '../engine/render/narration.mjs';
import {childCpuMs, usageMeter} from '../engine/render/resources.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const temp = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-metrics-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
};

test('child processor time is read where the system keeps it, and is null elsewhere', () => {
  const stat = (cutime, cstime) => `7 (a b) c) S 1 2 3 4 5 6 7 8 9 10 11 12 ${cutime} ${cstime} 20 0`;
  assert.equal(childCpuMs(() => stat(30, 5)), 350);
  assert.equal(childCpuMs(() => { throw new Error('no /proc'); }), null);
  let at = 100;
  const meter = usageMeter({cpu: (before) => (before ? {user: 2000, system: 1000} : {user: 0, system: 0}), resources: () => ({maxRSS: 2}), children: () => (at += 40)});
  assert.deepEqual(meter(), {cpuMs: 3, peakRssBytes: 2048, childCpuMs: 40});
});

test('the manifest carries stage times and resource figures', async (t) => {
  const dir = temp(t), doc = {...emptyDocument(), timeline: {fps: 25, scenes: [{id: 'a', duration: 1, layers: []}]}};
  await render({projectDir: dir, doc, formats: ['landscape'], outDir: path.join(dir, 'out')}, {
    engineHash: () => 'engine', creditsFor: () => 'credits\n',
    ffmpeg: async (args) => { if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'joined'); return {stderr: ''}; },
    createRenderer: async () => ({
      picture: async ({output}) => writeFileSync(output, 'segment'), audio: async ({output}) => writeFileSync(output, 'sound'),
      still: async ({output}) => writeFileSync(output, 'still'), close: async () => {},
    }),
  });
  const {metrics} = JSON.parse(readFileSync(path.join(dir, 'out/manifest.json'), 'utf8'));
  assert.ok(metrics.cpuMs >= 0 && metrics.peakRssBytes > 0 && metrics.stagesMs.render >= 0);
  assert.ok('childCpuMs' in metrics);
  assert.deepEqual([metrics.voice, metrics.rendererStarted], [{providers: {}, localLines: 0, localReused: 0}, true]);
});

test('narration counts takes by service and what the new ones are estimated to cost', async (t) => {
  const dir = temp(t), take = path.join(dir, 'take.wav');
  writeFileSync(take, 'not audio');
  const speaker = {
    providers: [{id: 'mock', remote: false}], estimate: () => ({usd: 0.25}),
    speak: async ({text}) => ({take: {file: take, seconds: 1, provider: 'mock', reused: text === 'again'}, warnings: []}),
  };
  const doc = {brief: {language: 'en'}, assets: [], timeline: {scenes: [{id: 'a', duration: 8, narration: [{id: 'l1', text: 'new'}, {id: 'l2', text: 'again'}]}]}};
  const {usage} = await addNarration({doc, workDir: temp(t), stageDir: temp(t), files: {}, speaker, synthesize: async () => assert.fail('not needed')});
  assert.deepEqual(usage, {providers: {mock: {lines: 2, reused: 1, estimatedUsd: 0.25}}, localLines: 0, localReused: 0});
});
