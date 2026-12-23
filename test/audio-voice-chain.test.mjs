// A voice a person enabled reaches narration through the render's own path. A fake provider and placeholder bytes.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {wavFromPcm} from '../engine/providers/files.mjs';
import {removeExpressiveProvider} from '../engine/audio/voice.mjs';
import {addNarration} from '../engine/render/narration.mjs';

const doc = (line) => ({brief: {language: 'en', narration: {mode: 'tts'}}, assets: [], timeline: {scenes: [{id: 'a', duration: 8, narration: [line]}]}});

test('the person\'s voice module performs a delivery, only once a person enabled it and only in its languages', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-voice-'));
  t.after(() => { removeExpressiveProvider('mine'); rmSync(dir, {recursive: true, force: true}); });
  const take = path.join(dir, 'take.wav');
  writeFileSync(take, wavFromPcm(Buffer.alloc(48_000), 24_000));
  const module = path.join(dir, 'mine.mjs');
  writeFileSync(module, `export default {id: 'mine', local: true, deliveries: ['whisper'], languages: ['en'], synthesize: async () => ({file: ${JSON.stringify(take)}})};`);
  mkdirSync(path.join(dir, 'stage'));
  const options = (env) => ({workDir: path.join(dir, 'work'), stageDir: path.join(dir, 'stage'), files: {}, localOnly: true,
    env: {DRISHYAFORGE_MEDIA_LEDGER_DIR: path.join(dir, 'ledger'), ...env}, synthesize: async () => { throw new Error('the built-in voice was asked'); }});
  const whisper = {id: 'l', text: 'Hello.', delivery: 'whisper'};
  await assert.rejects(addNarration({...options({DRISHYAFORGE_EXPRESSIVE_MODULE: module}), doc: doc(whisper)}), {code: 'CONSENT_REQUIRED'});
  const env = {DRISHYAFORGE_EXPRESSIVE_MODULE: module, DRISHYAFORGE_EXPRESSIVE_ENABLED_BY: 'Ann'};
  const out = await addNarration({...options(env), doc: doc(whisper)});
  assert.equal(out.doc.timeline.scenes[0].narration[0].seconds, 1);
  assert.ok(out.warnings.some((w) => w.code === 'AI_VOICE' && w.message.includes('mine')));
  await assert.rejects(addNarration({...options(env), doc: doc({id: 'h', text: 'नमस्ते', language: 'hi'})}), {code: 'TTS_UNSUPPORTED'});
});
