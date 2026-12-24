// What a final render refuses, and how the FFmpeg mix takes part in a render. Every heavy step is a fake; no media is made.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {confirmUse} from '../engine/assets/gate.mjs';
import {BUNDLED_FILTERS} from '../engine/audio/index.mjs';
import {render} from '../engine/render/index.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const project = (t, brief = {}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-final-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  mkdirSync(path.join(dir, 'sources'));
  const asset = (id, kind, extra = {}) => {
    writeFileSync(path.join(dir, `sources/${id}.bin`), id);
    return {id, kind, file: `sources/${id}.bin`, sha256: createHash('sha256').update(id).digest('hex'), rights: {status: 'owned', license: 'OWNED', evidence: {note: 'mine', checkedAt: '2026-01-01'}}, ...extra};
  };
  const doc = {...emptyDocument(brief), timeline: {fps: 25, scenes: [{id: 'a', duration: 2, layers: [], narration: []}]}};
  const calls = {mixes: [], audio: 0, pictures: [], narrated: 0};
  const deps = {
    engineHash: () => 'engine', creditsFor: () => 'credits\n',
    synthesize: async () => { calls.narrated++; throw new Error('recorded a voice'); },
    ffmpeg: async (args) => { if (args.includes('-filter_complex')) calls.mixes.push(args); if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'made'); return {stderr: ''}; },
    createRenderer: async () => ({
      picture: async ({output, props}) => { calls.pictures.push(props); writeFileSync(output, 'segment'); },
      audio: async ({output}) => { calls.audio++; writeFileSync(output, 'sound'); }, still: async ({output}) => writeFileSync(output, 'still'), close: async () => {},
    }),
  };
  const run = (quality = 'final', more = {}) => render({projectDir: dir, doc, formats: ['landscape'], quality, outDir: path.join(dir, 'out')}, {...deps, ...more});
  return {dir, doc, asset, calls, run};
};

test('a final render needs cleared set pictures, stages them, and reads the recorded confirmation', async (t) => {
  const {dir, doc, asset, calls, run} = project(t);
  const room = asset('room', 'image', {rights: {status: 'unverified'}});
  doc.assets = [room];
  doc.sets = [{id: 'home', name: 'Home', background: [{assetId: 'room'}]}];
  doc.timeline.scenes[0].setId = 'home';
  await assert.rejects(run(), {code: 'RIGHTS_REFUSED'});
  assert.equal(calls.pictures.length, 0);
  await run('preview'); // a preview is free
  assert.match(calls.pictures[0].files.room, /^a\//);
  const made = confirmUse({assetId: 'room', sha256: room.sha256, use: 'commercial', accepts: ['unknown'], by: 'Asha', note: 'I took it'});
  writeFileSync(path.join(dir, 'rights-confirmations.json'), JSON.stringify([made]));
  assert.ok((await run()).some((a) => a.name === 'obligations.txt'));
  assert.match(readFileSync(path.join(dir, 'out/obligations.txt'), 'utf8'), /Asha confirmed/);
});

test('an unready cinematic project is refused before any voice is recorded', async (t) => {
  const {doc, calls, run} = project(t, {style: 'cinematic', narration: {mode: 'tts'}});
  Object.assign(doc.timeline.scenes[0], {layers: [{id: 'c', type: 'character', character: 'pip'}], narration: [{id: 'n', text: 'Hello.'}]});
  await assert.rejects(run(), {code: 'NOT_READY'});
  assert.equal(calls.narrated, 0);
  await assert.rejects(run('preview'), /recorded a voice/);
});

test('the FFmpeg mix holds every sound with or without extra tracks, and new mixing rules make a new mix', async (t) => {
  const {doc, asset, calls, run} = project(t);
  doc.assets = [asset('clip', 'video', {duration: 9, hasAudio: true}), ...['line', 'song', 'ding', 'rain'].map((id) => asset(id, 'audio', {duration: 1}))];
  Object.assign(doc.timeline.scenes[0], {layers: [{id: 'l', type: 'video', assetId: 'clip'}], narration: [{id: 'n', text: 'Hi.', assetId: 'line'}]});
  doc.audio.music = [{id: 'm', assetId: 'song', loop: true}];
  doc.audio.sfx = [{id: 's', assetId: 'ding', start: 1}];
  await run('preview');
  assert.deepEqual([calls.audio, calls.mixes.length], [0, 1]);
  doc.audio.tracks = [{id: 't', kind: 'ambience', assetId: 'rain'}];
  await run('preview');
  assert.deepEqual([calls.audio, calls.mixes.length], [0, 2]);
  const inputs = calls.mixes[1].flatMap((a, i, all) => (all[i - 1] === '-i' ? [path.basename(a)] : []));
  const name = (id) => `${doc.assets.find((a) => a.id === id).sha256.slice(0, 24)}.bin`;
  assert.deepEqual(inputs.sort(), ['clip', 'line', 'song', 'ding', 'rain'].map(name).sort());
  await run('preview');
  assert.equal(calls.mixes.length, 2, 'an unchanged mix is kept');
  // The same document through a mixer that can do more is another mix.
  doc.audio.mix.processing = {narration: {highpassHz: 80}};
  await run('preview');
  await run('preview', {filters: [...BUNDLED_FILTERS, 'highpass']});
  assert.equal(calls.mixes.length, 4);
});

test('a clip that was never probed and has no sound stream is left out of the mix', async (t) => {
  const {doc, asset, calls, run} = project(t);
  doc.assets = [asset('mute', 'video', {duration: 9}), asset('talk', 'video', {duration: 9})];
  doc.timeline.scenes[0].layers = [{id: 'm', type: 'video', assetId: 'mute'}, {id: 't', type: 'video', assetId: 'talk'}];
  await run('preview', {ffprobe: async (file) => ({streams: [{codec_type: 'video'}, ...(file.includes(doc.assets[1].sha256.slice(0, 24)) ? [{codec_type: 'audio'}] : [])]})});
  assert.equal(calls.mixes[0].filter((a) => a === '-i').length, 1);
});

test('clean-up reaches the mix without extra tracks, using only the filters this ffmpeg reports', async (t) => {
  const {doc, asset, calls, run} = project(t);
  doc.assets = [asset('line', 'audio', {duration: 1})];
  doc.timeline.scenes[0].narration = [{id: 'n', text: 'Hi.', assetId: 'line'}];
  doc.audio.mix.processing = {narration: {highpassHz: 80, compressor: true}};
  const names = ['aformat', 'aresample', 'atrim', 'asetpts', 'adelay', 'apad', 'amix', 'volume', 'highpass'];
  await run('preview', {listFilters: async () => ({stdout: names.map((n) => ` ... ${n}   A->A  x`).join('\n')})});
  const graph = calls.mixes[0][calls.mixes[0].indexOf('-filter_complex') + 1];
  assert.equal(calls.audio, 0);
  assert.match(graph, /highpass=f=80/);
  assert.doesNotMatch(graph, /acompressor/);
});

test('a final render is not made without clean-up that was asked for', async (t) => {
  const {doc, asset, run} = project(t);
  doc.assets = [asset('line', 'audio', {duration: 1})];
  doc.timeline.scenes[0].narration = [{id: 'n', text: 'Hi.', assetId: 'line'}];
  doc.audio.mix.processing = {narration: {compressor: true}};
  await assert.rejects(run('final'), (e) => e.code === 'UNSUPPORTED' && /acompressor/.test(e.message));
});
