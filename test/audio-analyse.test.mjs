// Beats, transcription and alignment through the engine, command line and MCP. FFmpeg and the speech programs are
// fakes that write synthetic files; nothing is decoded or recognised.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';
import {wavFromPcm} from '../engine/providers/files.mjs';

// Without zod installed the engine is called as the tool would call it.
const TOOLS = await import('../mcp/tools.mjs').then((m) => m.TOOLS, () => null);
const direct = {
  beats_detect: (e, a) => e.detectBeats(a.projectId, a.assetId), music_cue_propose: (e, {projectId, ...a}) => e.cueMusic(projectId, a),
  transcribe_local: (e, a) => e.transcribeLocal(a.projectId, a.assetId), align_local: (e, a) => e.alignLocal(a.projectId, a.lineId),
};

/** A click every half second. */
const clicks = (seconds, rate) => {
  const pcm = Buffer.alloc(seconds * rate * 2);
  for (let at = 0; at < seconds * rate; at += rate / 2) for (let i = 0; i < 200; i++) pcm.writeInt16LE(i % 2 ? 20000 : -20000, (at + i) * 2);
  return pcm;
};

const setup = async (t, env = {}, speechRun) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-analyse-test-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const ffmpeg = async (args) => {
    const rate = Number(args[args.indexOf('-ar') + 1]);
    writeFileSync(args.at(-1), wavFromPcm(clicks(8, rate), rate));
    return {stdout: '', stderr: ''};
  };
  const engine = createEngine({dir: path.join(root, 'projects'), deps: {env, speechRun, ffmpeg, inspect: async () => ({kind: 'audio', duration: 8, hasAudio: true})}});
  const {id} = engine.createProject({name: 'B'});
  const file = path.join(root, 'song.wav');
  writeFileSync(file, wavFromPcm(Buffer.alloc(1600), 8000));
  const {asset} = await engine.importAsset(id, file, {});
  engine.applyEdit(id, [
    {op: 'addScene', scene: {id: 's1', duration: 2.9, layers: []}}, {op: 'addScene', scene: {id: 's2', duration: 3, layers: [], narration: [{id: 'n', text: 'Good morning', assetId: asset.id}]}},
    {op: 'addTrack', track: {id: 'bed', kind: 'music', assetId: asset.id}},
  ]);
  return {root, engine, id, assetId: asset.id};
};
const call = (name, args, engine) => { const tool = TOOLS?.find((x) => x.name === name); return tool ? tool.run(tool.input.parse(args), {engine}) : direct[name](engine, args); };

test('beats are detected, stored as markers, then used to propose cuts and a cue on a track', async (t) => {
  const {engine, id, assetId} = await setup(t);
  await assert.rejects(engine.proposeBeatEdits(id, {trackId: 'bed'}), {code: 'BAD_REQUEST'});
  const found = await call('beats_detect', {projectId: id, assetId}, engine);
  assert.ok(Math.abs(found.bpm - 120) < 1, String(found.bpm));
  engine.applyEdit(id, found.ops, {baseRevision: found.baseRevision});
  assert.equal(engine.getProject(id).doc.audio.beats[0].assetId, assetId);
  const cuts = await run(['beatEdits', id, 'bed'], engine);
  assert.equal(cuts.ops[0].sceneId, 's1');
  const cue = await call('music_cue_propose', {projectId: id, trackId: 'bed', cueSeconds: 1.1, atSeconds: 3}, engine);
  assert.equal(cue.ops[0].op, 'updateTrack');
  engine.applyEdit(id, cue.ops, {baseRevision: cue.baseRevision});
  assert.throws(() => engine.applyEdit(id, [{op: 'setBeats', assetId, beats: {beats: [2, 1]}}]), {code: 'VALIDATION_FAILED'});
});

test('recognition and alignment refuse clearly when nothing is configured', async (t) => {
  const {engine, id, assetId} = await setup(t);
  assert.equal(engine.capabilities().speech.transcription.available, false);
  assert.ok(engine.capabilities().voiceLanguages.gu);
  await assert.rejects(call('transcribe_local', {projectId: id, assetId}, engine), {code: 'UNAVAILABLE'});
  await assert.rejects(call('align_local', {projectId: id, lineId: 'n'}, engine), {code: 'UNAVAILABLE'});
});

test('a configured recogniser and aligner give a transcript and word times', async (t) => {
  const programs = mkdtempSync(path.join(tmpdir(), 'df-bin-'));
  t.after(() => rmSync(programs, {recursive: true, force: true}));
  const bin = path.join(programs, 'tool');
  writeFileSync(bin, '');
  const env = {DRISHYAFORGE_WHISPER_BIN: bin, DRISHYAFORGE_WHISPER_MODEL: bin, DRISHYAFORGE_MFA_BIN: bin, DRISHYAFORGE_MFA_MODELS: '{"en":{"dictionary":"d","acoustic":"a"}}'};
  const speechRun = async (_, args) => {
    if (args[0] === 'align_one') writeFileSync(args[5], JSON.stringify({tiers: {words: {entries: [[0, 0.4, 'good'], [0.5, 1, 'morning']]}}}));
    else writeFileSync(`${args[args.indexOf('-of') + 1]}.json`, JSON.stringify({transcription: [{text: ' Good', offsets: {from: 0, to: 400}}]}));
  };
  const {engine, id, assetId} = await setup(t, env, speechRun);
  const heard = await run(['transcribeLocal', id, assetId], engine);
  assert.equal(heard.ops[0].source, 'local:whisper-cpp');
  engine.applyEdit(id, heard.ops, {baseRevision: heard.baseRevision});
  const aligned = await call('align_local', {projectId: id, lineId: 'n'}, engine);
  assert.deepEqual(aligned.words.map((w) => w.start), [0, 0.5]);
  engine.applyEdit(id, aligned.ops, {baseRevision: aligned.baseRevision});
  assert.ok((await engine.proposeMouthCues(id, {n: aligned.words})));
});
