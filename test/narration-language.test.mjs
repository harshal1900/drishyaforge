// A stand-in local program and placeholder bytes. No speech is made.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {spokenText, voiceLanguages} from '../engine/audio/language.mjs';
import {wavFromPcm} from '../engine/providers/files.mjs';
import {createSpeaker} from '../engine/providers/speak.mjs';
import {voiceFromEnv} from '../engine/providers/voice.mjs';
import {addNarration} from '../engine/render/narration.mjs';

const doc = (lines, narration = {}) => ({brief: {language: 'en', narration: {mode: 'tts', ...narration}}, assets: [],
  timeline: {scenes: [{id: 'a', duration: 8, narration: lines}]}});

test('respellings are whole words in any script and never chain', () => {
  const brief = {language: 'hi-IN', narration: {pronunciations: {SQL: 'sequel', sequel: 'x', hi: {'कम': 'कsम'}}}};
  assert.equal(spokenText({text: 'SQL और कम, कमल MySQL'}, brief), 'sequel और कsम, कमल MySQL');
  assert.equal(spokenText({text: 'કેમ છો', language: 'gu', pronunciations: {'છો': 'છે'}}, brief), 'કેમ છે');
  assert.equal(spokenText({text: 'as written'}, {}), 'as written');
});

test('local-only narration uses Piper and refuses what no voice here speaks', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-lang-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const env = {DRISHYAFORGE_PIPER_BIN: '/opt/piper', DRISHYAFORGE_PIPER_VOICES: '{"hi":{"model":"/m/hi.onnx"}}'};
  const said = [];
  const run = async (bin, args, {input}) => {
    said.push(input);
    writeFileSync(args[args.indexOf('--output_file') + 1], wavFromPcm(Buffer.alloc(48_000), 24_000));
  };
  const speaker = createSpeaker({env, cacheDir: path.join(dir, 'takes'), ledgerDir: path.join(dir, 'ledger'), chain: [voiceFromEnv('piper', env, {run})]});
  const synthesize = async () => { throw new Error('the English voice must not be asked'); };
  const options = {workDir: dir, stageDir: path.join(dir, 'stage'), synthesize, speaker, localOnly: true, env};
  const out = await addNarration({...options, files: {}, doc: doc([{id: 'l', text: 'नमस्ते API', language: 'hi'}], {pronunciations: {API: 'ए पी आई'}})});
  assert.deepEqual(said, ['नमस्ते ए पी आई\n']);
  assert.equal(out.doc.timeline.scenes[0].narration[0].text, 'नमस्ते API');
  for (const line of [{id: 'g', text: 'કેમ છો', language: 'gu'}, {id: 'h', text: 'नमस्ते'}]) {
    await assert.rejects(addNarration({...options, files: {}, doc: doc([line])}), {code: 'TTS_UNSUPPORTED'});
  }
  const table = voiceLanguages({env});
  assert.deepEqual(table.hi.providers, [{id: 'piper', local: true}]);
  assert.deepEqual([table.gu.providers, table.gu.builtIn, table.gu.captions], [[], false, true]);
});
