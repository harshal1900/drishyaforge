// Regressions for defects found in the pre-release review of providers, asset search, scripts and the command line.
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {searchAssets} from '../engine/assets/index.mjs';
import {localSpeechFromEnv} from '../engine/audio/recognisers.mjs';
import {run} from '../engine/cli.mjs';
import {renderPdfPages} from '../engine/media/slide-pages.mjs';
import {createSpeaker} from '../engine/providers/speak.mjs';
import {EPISODE_SOURCES} from '../engine/render/cache.mjs';

const temp = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-review-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
};

test('a local voice program that cannot start falls back instead of stopping the narration', async (t) => {
  const dir = temp(t);
  const env = {DRISHYAFORGE_VOICE_PROVIDERS: 'piper', DRISHYAFORGE_PIPER_BIN: path.join(dir, 'no-such-piper'), DRISHYAFORGE_PIPER_VOICES: JSON.stringify({en: {model: path.join(dir, 'v.onnx')}})};
  const speaker = createSpeaker({env, cacheDir: path.join(dir, 'cache'), ledgerDir: path.join(dir, 'ledger')});
  const {take, warnings, error} = await speaker.speak({text: 'Hello there'});
  assert.equal(take, null);
  assert.equal(error.code, 'PROVIDER_CONFIG');
  assert.match(warnings.at(-1).message, /could not be started/);
});

test('other installed programs that cannot start are refused with a code', async (t) => {
  const dir = temp(t), bin = path.join(dir, 'not-a-program'), model = path.join(dir, 'ggml-small.bin'), pdf = path.join(dir, 'a.pdf');
  mkdirSync(bin); // exists, so it passes the configuration check, and cannot be run
  writeFileSync(model, '');
  writeFileSync(pdf, '%PDF-1.7\n');
  const {transcriber} = localSpeechFromEnv({DRISHYAFORGE_WHISPER_BIN: bin, DRISHYAFORGE_WHISPER_MODEL: model});
  await assert.rejects(transcriber.transcribe('a.wav'), {code: 'TOOL_FAILED'});
  await assert.rejects(renderPdfPages(pdf, dir, {env: {DRISHYAFORGE_PDFTOPPM: bin}}), {code: 'TOOL_FAILED'});
});

test('search results with nothing to identify them by are all kept', async () => {
  const provider = {id: 'mine', search: async () => [{title: 'one', rights: {}}, {title: 'two', rights: {}}]};
  const {results, rejected} = await searchAssets('rain', {providers: [provider], allowNetwork: true});
  assert.equal(results.length + rejected.length, 2);
});

test('a command missing its file answers with its usage', async () => {
  const none = {};
  for (const argv of [['storyboardPlan', 'p'], ['transcript', 'p', 'a'], ['align', 'p', 'l'], ['rig', 'p'], ['import', 'p'], ['generate', 'p', '--consent', '--max-usd', '1']]) {
    await assert.rejects(run(argv, none), (error) => error.code === 'BAD_REQUEST' && error.message.startsWith(`usage: df ${argv[0]} `), argv.join(' '));
  }
});

test('the scene cache of legacy episodes follows every module their templates draw with', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const files = (p) => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => files(path.join(p, f))) : [p]);
  const drawn = files(path.join(root, 'src')).filter((f) => !f.startsWith(path.join(root, 'src', 'timeline') + path.sep) && /\.tsx?$/.test(f));
  const used = drawn.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/from '((?:\.\.\/)+engine\/[^']+)'/g)].map((m) => path.relative(root, path.resolve(path.dirname(f), m[1])).split(path.sep).join('/')));
  assert.ok(used.includes('engine/rig-pose.mjs'));
  assert.deepEqual(used.filter((f) => !EPISODE_SOURCES.includes(f)), []);
  assert.ok(EPISODE_SOURCES.every((s) => existsSync(path.join(root, s)) || s === 'package-lock.json'));
});

test('covers are rendered in the shapes the episode is made in', async (t) => {
  const dir = temp(t), episode = path.join(dir, 'episode');
  const before = process.env.DRISHYAFORGE_WORKSPACE;
  process.env.DRISHYAFORGE_WORKSPACE = path.join(dir, 'workspace');
  t.after(() => { if (before === undefined) delete process.env.DRISHYAFORGE_WORKSPACE; else process.env.DRISHYAFORGE_WORKSPACE = before; });
  mkdirSync(episode);
  const write = (name, value) => writeFileSync(path.join(episode, name), JSON.stringify(value));
  write('project.json', {title: 'T', subject: 's', platforms: ['youtube'], formats: ['square'], video: {}});
  write('episode.json', {episode: 'covers', take: 'v1', scenes: []});
  write('thumbnails.json', {designs: {a: {design: 'title', title: 'T'}}});
  const {thumbnails} = await import('../scripts/thumbnails.mjs');
  const made = [];
  thumbnails(episode, {remotion: (args) => made.push(args[2])});
  assert.deepEqual(made, ['Thumbnail-square']);
});
