// Rig licences, AI voices and voice consent through the engine, the final render gate and the credits. Every heavy
// step is a fake; the "recordings" are text files and nothing is synthesised.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';
import {render} from '../engine/render/index.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const temp = (t) => { const dir = mkdtempSync(path.join(tmpdir(), 'df-report-')); t.after(() => rmSync(dir, {recursive: true, force: true})); return dir; };
const rig = (extra) => ({rigVersion: 1, id: 'kid', name: 'Kid', size: {width: 10, height: 10}, parts: [{id: 'body'}], ...extra});

test('a rig without recorded rights blocks a final use until a person confirms it, and a licensed one is credited', async (t) => {
  const engine = createEngine({dir: temp(t)});
  const {id} = engine.createProject({name: 'p'});
  engine.applyEdit(id, [{op: 'setCharacters', characters: [rig()]}, {op: 'setCast', cast: [{id: 'sam', name: 'Sam', rig: 'kid'}]},
    {op: 'addScene', scene: {id: 's', duration: 2, layers: [{id: 'c', type: 'character', actorId: 'sam'}]}}]);
  let report = await engine.deliverableReport(id);
  assert.deepEqual(report.blocked.map((i) => [i.kind, i.assetId, i.needsConfirmation]), [['rig', 'rig:kid', ['unknown']]]);
  assert.deepEqual(report.credits.unverified, ['rig:kid']);
  await engine.confirmAssetRights(id, 'rig:kid', {use: 'commercial', accepts: ['unknown'], by: 'Asha', note: 'I drew it', confirm: true});
  assert.equal((await engine.deliverableReport(id)).ok, true);
  const rights = {status: 'licensed', license: 'CC-BY-4.0', creator: 'Ann', sourcePage: 'https://example.org/r', evidence: {url: 'https://example.org/l', checkedAt: '2026-01-01'}};
  engine.applyEdit(id, [{op: 'setCharacters', characters: [rig({rights})]}]);
  report = await engine.deliverableReport(id);
  assert.equal(report.ok, true);
  assert.match(report.credits.text, /Character "Kid" by Ann, CC BY 4.0/);
});

test('a cloned or own voice needs a consent that a confirmation cannot replace, and it can be withdrawn', async (t) => {
  const dir = temp(t);
  const engine = createEngine({dir: path.join(dir, 'projects'), deps: {inspect: async () => ({kind: 'audio', duration: 1, hasAudio: true})}});
  const {id} = engine.createProject({name: 'p'});
  const file = path.join(dir, 'me.wav');
  writeFileSync(file, 'me');
  const {asset} = await engine.importAsset(id, file, {rights: {status: 'owned', license: 'OWNED', voiceType: 'user'}});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 's', duration: 2, layers: [], narration: [{id: 'n', text: 'Hi', assetId: asset.id}]}}]);
  assert.equal((await engine.deliverableReport(id)).blocked[0].needsConsent, `asset:${asset.sha256}`);
  await assert.rejects(engine.recordVoiceConsent(id, {voice: asset.id}), {code: 'BAD_REQUEST'});
  if (!process.stdin.isTTY) {
    const declaration = path.join(dir, 'c.json');
    writeFileSync(declaration, '{}');
    await assert.rejects(async () => run(['voiceConsent', id, declaration], engine), {code: 'HUMAN_REQUIRED'});
  }
  const said = {voice: asset.id, speaker: 'Asha', by: 'Asha', note: 'it is my voice', uses: ['commercial'], confirm: true};
  await engine.recordVoiceConsent(id, said);
  const report = await engine.deliverableReport(id);
  assert.equal(report.ok, true);
  assert.match(report.items[0].obligations.join(), /recorded the consent of Asha/);
  assert.equal((await engine.deliverableReport(id, {use: 'noncommercial'})).ok, false);
  await engine.recordVoiceConsent(id, {voice: asset.id, by: 'Asha', revoke: true, confirm: true});
  assert.equal((await engine.deliverableReport(id)).ok, false);
});

const project = (t) => {
  const dir = temp(t);
  mkdirSync(path.join(dir, 'sources'));
  const doc = {...emptyDocument({narration: {mode: 'tts'}}), timeline: {fps: 25, scenes: [{id: 'a', duration: 2, layers: [], narration: [{id: 'n', text: 'Hello.'}]}]}};
  const deps = {
    engineHash: () => 'engine',
    synthesize: async ({spec, workDir}) => {
      const out = path.join(workDir, 'made');
      mkdirSync(out, {recursive: true});
      writeFileSync(path.join(out, 'l.wav'), 'take');
      return {dir: out, narration: {scenes: Object.fromEntries(spec.scenes.map((s) => [s.id, [{file: 'l.wav', seconds: 1}]]))}};
    },
    ffmpeg: async (args) => { if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'made'); return {stderr: ''}; },
    createRenderer: async () => ({
      picture: async ({output}) => writeFileSync(output, 'segment'), audio: async ({output}) => writeFileSync(output, 'sound'),
      still: async ({output}) => writeFileSync(output, 'still'), close: async () => {},
    }),
  };
  const go = () => render({projectDir: dir, doc, formats: ['landscape'], quality: 'final', outDir: path.join(dir, 'out'), localVoiceOnly: true}, deps);
  return {dir, doc, go, read: (name) => readFileSync(path.join(dir, 'out', name), 'utf8')};
};

test('a final render records the AI voice with provider, model and voice in the report, credits and manifest', async (t) => {
  const {go, read} = project(t);
  const names = (await go()).map((a) => a.name);
  assert.ok(names.includes('rights-report.json'));
  assert.match(read('credits.txt'), /AI-generated \(kokoro, voice am_puck\)/);
  const [item] = JSON.parse(read('rights-report.json')).items;
  assert.deepEqual([item.kind, item.assetId, item.provenance.model, item.provenance.aiGenerated], ['voice', 'voice:kokoro:am_puck', 'kokoro', true]);
  assert.equal(JSON.parse(read('manifest.json')).voices[0].voice, 'am_puck');
});
