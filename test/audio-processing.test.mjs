// Sound clean-up: the added steps, refusal of unknown settings and what a final render does without a filter.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mixTool} from '../engine/audio/mix-tool.mjs';
import {BUNDLED_FILTERS, cleanupFilter, PROCESSING_STEPS, processingChain} from '../engine/audio/filters.mjs';
import {createEngine} from '../engine/index.mjs';
import {validateDocument} from '../engine/schema.mjs';

const all = Object.values(PROCESSING_STEPS);

test('every step builds its filter, in order, and a full chain needs a full ffmpeg', async () => {
  const options = {limiter: true, highpassHz: 80, lowpassHz: 12000, noiseReduction: 'light', gate: true, eq: [{hz: 3000, gainDb: 2}], deEss: 'light', compressor: true};
  const chain = cleanupFilter(options, {filters: all});
  assert.deepEqual(chain.split(',').map((f) => f.split('=')[0]), all);
  assert.match(chain, /alimiter=limit=0\.891251:level=false$/);
  assert.match(cleanupFilter({limiter: {ceilingDb: -3}, loudness: true}, {filters: [...all, 'loudnorm']}), /alimiter=.*,loudnorm=/);
  assert.deepEqual(processingChain(options, {filters: BUNDLED_FILTERS}).skipped, all);
  assert.deepEqual(await mixTool({narration: {deEss: 'medium'}}, BUNDLED_FILTERS, {env: {}}), {filters: BUNDLED_FILTERS});
  for (const bad of [{deess: 'light'}, {deEss: 'hard'}, {gate: {thresholdDb: 0}}, {limiter: {ceilingDb: 3}}, {lowpassHz: 10}]) {
    assert.throws(() => processingChain(bad, {filters: all}), {code: 'BAD_REQUEST'}, JSON.stringify(bad));
  }
});

test('a setting is checked when it is made, and capabilities say what needs a full ffmpeg', () => {
  const doc = (processing) => ({schemaVersion: 1, brief: {}, assets: [], audio: {music: [], sfx: [], mix: {processing}}, transcripts: {}, timeline: {fps: 30, scenes: []}});
  const about = (processing) => validateDocument(doc(processing)).filter((p) => p.path.startsWith('audio.mix.processing'));
  assert.deepEqual(about({narration: {highpassHz: 80, gate: true}}), []);
  assert.match(about({narration: {reverb: 1}})[0].message, /unknown sound processing "reverb"/);
  assert.equal(about({narration: {eq: [null]}}).length, 1);
  const {audioProcessing} = createEngine({dir: '/nonexistent', deps: {env: {}}}).capabilities();
  assert.equal(audioProcessing.needsFullFfmpeg.length, all.length);
  assert.equal(audioProcessing.fullFfmpegSet, false);
});
