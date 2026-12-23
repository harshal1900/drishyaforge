// Mock program and fake takes only: nothing is synthesised, installed or sent.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {negotiateVoice, requireVoice} from '../engine/audio/voice.mjs';
import {wavFromPcm} from '../engine/providers/files.mjs';
import {createSpeaker} from '../engine/providers/speak.mjs';
import {voiceFromEnv} from '../engine/providers/voice.mjs';

test('unsupported language, delivery and pitch are refused, never substituted', () => {
  const hindi = negotiateVoice({text: 'x', delivery: 'sad', pitch: 2}, {brief: {language: 'hi-IN'}, env: {}});
  assert.equal(hindi.supported, false);
  assert.deepEqual(hindi.unsupported.map((u) => u.control), ['language', 'delivery', 'pitch']);
  assert.throws(() => requireVoice({text: 'x'}, {brief: {language: 'gu'}, env: {}}), {code: 'UNSUPPORTED'});
  assert.equal(requireVoice({text: 'x', pauseAfter: 1}, {env: {}}).pauseAfter, 1);
});

test('piper speaks only its configured languages and recorded deliveries', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-voice-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const calls = [];
  const run = async (bin, args, {input}) => {
    calls.push({bin, args, input});
    writeFileSync(args[args.indexOf('--output_file') + 1], wavFromPcm(Buffer.alloc(4800), 24_000));
  };
  const env = {DRISHYAFORGE_PIPER_BIN: '/opt/piper', DRISHYAFORGE_PIPER_VOICES: JSON.stringify({de: {model: '/m/de.onnx', speakers: {conversational: 4, whisper: 7}}, gu: {model: '/m/gu.onnx'}})};
  assert.equal(voiceFromEnv('piper', {}), null);
  assert.throws(() => voiceFromEnv('piper', {...env, DRISHYAFORGE_PIPER_VOICES: '{"de":{"model":"relative.onnx"}}'}), {code: 'PROVIDER_CONFIG'});
  const piper = voiceFromEnv('piper', env, {run});
  const speaker = createSpeaker({env, chain: [piper], cacheDir: path.join(dir, 'cache'), ledgerDir: dir});

  const whispered = await speaker.speak({text: 'leise', language: 'de-DE', delivery: 'whisper', speed: 2});
  assert.ok(whispered.take && !whispered.warnings.length);
  assert.deepEqual(calls[0].args.slice(0, 2), ['--model', '/m/de.onnx']);
  assert.equal(calls[0].args[calls[0].args.indexOf('--speaker') + 1], '7');
  assert.equal(calls[0].args[calls[0].args.indexOf('--length_scale') + 1], '0.5');
  assert.equal(calls[0].input, 'leise\n');

  const gujarati = await speaker.speak({text: 'કેમ છો', language: 'gu', delivery: 'whisper'});
  assert.equal(gujarati.take.delivery, 'conversational');
  assert.equal(gujarati.warnings[0].code, 'DELIVERY_UNSUPPORTED');

  const hindi = await speaker.speak({text: 'नमस्ते', language: 'hi'});
  assert.equal(hindi.take, null);
  assert.equal(hindi.warnings[0].code, 'LANGUAGE_UNSUPPORTED');
  assert.equal(calls.length, 2);
  assert.equal(negotiateVoice({delivery: 'whisper'}, {backend: 'piper', brief: {language: 'de'}, env}).supported, true);
});
