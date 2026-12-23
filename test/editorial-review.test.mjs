// Mock sampler and model: no media, no network.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {mockProvider} from '../engine/brain/providers.mjs';
import {analyseFootage, ffmpegSampler, modelAnalyser, reviewRender} from '../engine/editorial-review.mjs';
import {planVariant} from '../engine/editorial-variants.mjs';
import {applyOps} from '../engine/ops.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const project = () => {
  const doc = emptyDocument();
  doc.timeline.scenes = ['a', 'b'].map((id) => ({id, duration: 4, layers: [{id: `t-${id}`, type: 'title', text: 'Hello'}]}));
  return {doc, revision: 2};
};
const sample = async ({times}) => ({frames: times.map((t) => ({...t, data: 'AA=='})), audio: []});

test('external review needs consent and a price, and proposals stay inside their scene', async () => {
  const reply = {findings: [
    {sceneId: 'a', issue: 'title is small', ops: [{op: 'setTextStyle', sceneId: 'a', layerId: 't-a', style: {size: 90}}]},
    {sceneId: 'b', issue: 'remove everything', ops: [{op: 'removeScene', sceneId: 'a'}]},
  ]};
  const provider = mockProvider([reply], {remote: true});
  const unpriced = modelAnalyser(provider);
  await assert.rejects(reviewRender({project: project(), sample, analyser: unpriced}), /consent/);
  await assert.rejects(reviewRender({project: project(), sample, analyser: unpriced, consent: {frames: true, maxUsd: 1}}), /price/);
  const analyser = modelAnalyser({...provider, maxPrice: {prompt: 1, completion: 2}});
  await assert.rejects(reviewRender({project: project(), sample, analyser, consent: {frames: true, maxUsd: 0}}), /more than accepted/);
  assert.equal(provider.calls.length, 0);
  const input = project(), before = JSON.stringify(input.doc);
  const result = await reviewRender({project: input, sample, analyser, consent: {frames: true, maxUsd: 1}});
  assert.equal(result.status, 'needs-human-acceptance');
  assert.deepEqual(result.proposals.map((p) => p.sceneId), ['a']);
  assert.equal(result.refused.length, 1);
  assert.deepEqual(result.reuse.unchangedScenes, ['b']);
  assert.equal(JSON.stringify(input.doc), before);
  await assert.rejects(reviewRender({project: input, job: {revision: 1}}), /older revision/);
});

test('without a model there are local checks only; the sampler leaves no files behind', async (t) => {
  const input = project();
  input.doc.timeline.scenes[1].duration = 0.2;
  const result = await reviewRender({project: input});
  assert.deepEqual([result.reviewer, result.findings[0].code], ['local checks', 'TEXT_TOO_FAST']);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'df-review-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const calls = [];
  const sampler = ffmpegSampler({file: 'in.mp4', workDir: dir, run: async (args) => { calls.push(args); writeFileSync(args.at(-1), 'x'); }});
  const got = await sampler({times: [{sceneId: 'a', time: 1}]});
  assert.equal(got.frames[0].data, 'eA==');
  assert.ok(calls[0].includes('-frames:v'));
  input.doc.assets = [{id: 'v', kind: 'video', file: 'sources/v.mp4', duration: 20}];
  assert.equal((await analyseFootage({project: input, assetId: 'v'})).source, 'local metadata and transcript');
});

test('ad variants differ by what carries them and ask for missing music', () => {
  const doc = emptyDocument();
  doc.assets = ['p1', 'p2', 'p3'].map((id) => ({id, kind: 'image', file: `sources/${id}.png`}));
  const options = {script: 'Baked this morning\nCrisp crust\nVisit us today', assetIds: ['p1', 'p2', 'p3']};
  const music = planVariant(doc, {...options, variant: 'music-led', bpm: 120});
  assert.equal(music.ready, false);
  const scenes = applyOps(doc, music.ops).timeline.scenes;
  assert.ok(scenes.every((s) => Number.isInteger(Math.round(s.duration * 2000) / 1000)));
  assert.ok(scenes.every((s) => !s.narration?.length));
  assert.equal(applyOps(doc, planVariant(doc, {...options, variant: 'voice-led'}).ops).brief.narration.mode, 'tts');
  assert.ok(applyOps(doc, planVariant(doc, {...options, variant: 'caption-led'}).ops).brief.captions.size >= 1.3);
});
