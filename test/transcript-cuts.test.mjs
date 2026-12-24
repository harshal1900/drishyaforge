// From a recording to applied cuts through the engine, with stand-ins for whisper.cpp and FFmpeg; the model download
// with a stand-in for the network.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {cutOptions, proposeCutOps, proposeCuts} from '../engine/audio/cuts.mjs';
import {downloadWhisperModel, WHISPER_MODELS, whisperModelPath} from '../engine/audio/whisper-models.mjs';
import {createEngine} from '../engine/index.mjs';

const temp = (t) => { const dir = mkdtempSync(path.join(os.tmpdir(), 'df-words-test-')); t.after(() => rmSync(dir, {recursive: true, force: true})); return dir; };
const words = (list) => [{start: list[0][1], end: list.at(-1)[2], text: list.map((w) => w[0]).join(' '), words: list.map(([text, start, end]) => ({text, start, end}))}];

test('words that differ only in their vowel signs are not taken for a repeat', () => {
  assert.deepEqual(proposeCuts(words([['का', 0, 0.4], ['की', 0.5, 0.9], ['ગામ', 1, 1.4], ['ગમ', 1.5, 1.9]])).ranges, []);
  assert.equal(proposeCuts(words([['पानी', 0, 0.4], ['पानी', 0.5, 0.9], ['दो', 1, 1.4]])).ranges[0].reason, 'repeat');
});

test('filler words can be named for any language, and settings are checked', () => {
  const found = proposeCuts(words([['मतलब,', 0, 0.4], ['पानी', 0.5, 0.9]]), {fillerWords: ['मतलब']});
  assert.equal(found.ranges[0].reason, 'filler');
  assert.ok(found.ranges[0].to <= 0.5);
  for (const bad of [{minSilence: '1'}, {fillers: 'no'}, {fillerWords: 'um'}, {from: 3}]) assert.throws(() => cutOptions(bad), {code: 'BAD_REQUEST'});
});

test('a long recording is transcribed, the transcript applied and the proposed cuts keep every word', async (t) => {
  const root = temp(t), bin = path.join(root, 'whisper-cli');
  const env = {DRISHYAFORGE_WHISPER_BIN: bin, DRISHYAFORGE_WHISPER_MODEL: 'base', DRISHYAFORGE_MODELS: root};
  writeFileSync(bin, '');
  const heard = [['So', 0, 500], ['um', 600, 900], ['flour', 1000, 1600], ['and', 4000, 4300], ['water', 4400, 5000]];
  let ran, wav;
  const engine = createEngine({dir: path.join(root, 'projects'), deps: {env, inspect: async () => ({kind: 'video', width: 1920, height: 1080, fps: 30, duration: 3000, hasAudio: true}),
    ffmpeg: async (args) => { wav = args; writeFileSync(args.at(-1), 'wav'); },
    speechRun: async (_, args, options) => {
      ran = {args, options};
      writeFileSync(`${args[args.indexOf('-of') + 1]}.json`, JSON.stringify({transcription: heard.map(([text, from, to]) => ({text, offsets: {from, to}}))}));
    }}});
  const {id} = engine.createProject({name: 'Talk'});
  writeFileSync(path.join(root, 'talk.mp4'), 'video');
  const {asset} = await engine.importAsset(id, path.join(root, 'talk.mp4'));
  // The model is named but not downloaded yet.
  await assert.rejects(engine.transcribeLocal(id, asset.id), {code: 'UNAVAILABLE'});
  mkdirSync(path.join(root, 'whisper'));
  writeFileSync(whisperModelPath('base', env), 'model');
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 's', duration: 6, layers: [{id: 'v', type: 'video', assetId: asset.id}]}}]);

  const heardBack = await engine.transcribeLocal(id, asset.id, {language: 'en'});
  assert.equal(ran.args[ran.args.indexOf('-m') + 1], whisperModelPath('base', env));
  assert.equal(ran.options.timeoutMs, 12_000_000);
  assert.equal(wav[wav.indexOf('-t') + 1], String(4 * 3600));
  engine.applyEdit(id, heardBack.ops, {baseRevision: heardBack.baseRevision});

  const project = engine.getProject(id);
  const {ops, ranges} = proposeCutOps(project.doc, asset.id);
  assert.deepEqual(ranges.map((r) => r.reason), ['filler', 'silence', 'silence']);
  for (const [, from, to] of heard.filter((w) => w[0] !== 'um')) {
    assert.ok(ranges.every((r) => r.to <= from / 1000 || r.from >= to / 1000), 'no cut takes part of a word');
  }
  engine.applyEdit(id, ops, {baseRevision: project.revision});
  assert.ok(engine.getSourceTimeMap(id, asset.id).spans.length >= 3);
});

test('a model is kept only when its size and checksum match, and is not fetched twice', async (t) => {
  const env = {DRISHYAFORGE_MODELS: temp(t)}, data = Buffer.from('a very small stand-in model');
  const model = {bytes: data.length, sha256: createHash('sha256').update(data).digest('hex')};
  let fetched = 0;
  const fetch = (body) => async (url) => { fetched++; assert.match(url, /^https:\/\/huggingface\.co\/ggerganov\/whisper\.cpp\/resolve\/[0-9a-f]{40}\/ggml-tiny\.bin$/); return new Response(body); };
  for (const bad of [Buffer.from('x'), Buffer.alloc(data.length), Buffer.alloc(data.length + 1)]) {
    await assert.rejects(downloadWhisperModel('tiny', {env, model, fetch: fetch(bad)}), {code: 'DOWNLOAD_FAILED'});
    assert.ok(!existsSync(whisperModelPath('tiny', env)) && !existsSync(`${whisperModelPath('tiny', env)}.partial`));
  }
  assert.equal((await downloadWhisperModel('tiny', {env, model, fetch: fetch(data)})).downloaded, true);
  assert.deepEqual(readFileSync(whisperModelPath('tiny', env)), data);
  assert.equal((await downloadWhisperModel('tiny', {env, model, fetch: fetch(data)})).downloaded, false);
  assert.equal(fetched, 4);
  await assert.rejects(downloadWhisperModel('large', {env}), {code: 'BAD_REQUEST'});
  for (const pinned of Object.values(WHISPER_MODELS)) assert.match(pinned.sha256, /^[0-9a-f]{64}$/);
});
