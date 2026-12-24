// Voice negotiation: what each voice says it can do, what a line would get, and the Indic Parler helper
// with a stand-in process. Nothing is synthesised or downloaded.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {voiceOptions} from '../engine/audio/language.mjs';
import {createEngine} from '../engine/index.mjs';
import {wavFromPcm} from '../engine/providers/files.mjs';
import {parlerDescription} from '../engine/providers/parler.mjs';
import {createSpeaker} from '../engine/providers/speak.mjs';
import {voiceFromEnv} from '../engine/providers/voice.mjs';
import {addNarration, voicePlan} from '../engine/render/narration.mjs';
import {validateDocument} from '../engine/schema.mjs';

const temp = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-plan-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
};
const doc = (narration, brief = {}) => ({brief: {language: 'en', narration: {mode: 'tts', voice: 'am_puck'}, ...brief}, assets: [], timeline: {scenes: [{id: 's', narration}]}});

test('a line says what the voice that would read it will not perform', () => {
  const plan = voicePlan(doc([
    {id: 'a', text: 'Hello', delivery: 'sad', pitch: 2, intensity: 'high', emphasis: ['Hello']},
    {id: 'g', text: 'કેમ છો', language: 'gu'},
    {id: 'r', text: 'mine', assetId: 'x'},
  ]), {env: {}});
  assert.deepEqual(plan.lines[0].unsupported.map((u) => u.control), ['delivery', 'pitch', 'intensity', 'emphasis']);
  assert.match(plan.lines[1].blocked, /no voice set up here reads "gu"/);
  assert.deepEqual([plan.lines[2].provider, plan.ready], ['recorded', false]);
  assert.deepEqual(voiceOptions({env: {}}).gu, []);
  assert.deepEqual(voiceOptions({env: {}}).en.map((v) => v.id), ['kokoro']);
});

test('instructed speech services are asked for pitch, liveliness and stressed words', async () => {
  let sent;
  const env = {DRISHYAFORGE_SPEECH_BASE_URL: 'http://127.0.0.1:9/v1', DRISHYAFORGE_SPEECH_MODEL: 'm', DRISHYAFORGE_SPEECH_VOICE: 'v', DRISHYAFORGE_SPEECH_INSTRUCTIONS: 'yes'};
  const fetch = async (url, init) => {
    sent = JSON.parse(init.body);
    return new Response(wavFromPcm(Buffer.alloc(4800), 24_000), {headers: {'content-type': 'audio/wav'}});
  };
  const service = voiceFromEnv('openai-speech', env, {fetch});
  await service.synthesize({text: 'x', voice: 'v', delivery: 'serious', pitch: -2, intensity: 'low', emphasis: ['x']});
  assert.match(sent.instructions, /serious.*lower pitch.*subdued.*Stress these words: x/);
});

test('strict narration refuses before anything is recorded', async (t) => {
  const dir = temp(t);
  const synthesize = async () => { throw new Error('nothing may be recorded'); };
  const strict = doc([{id: 'a', text: 'Hi', delivery: 'whisper'}], {narration: {mode: 'tts', strict: true}});
  await assert.rejects(addNarration({doc: strict, workDir: dir, stageDir: path.join(dir, 's'), files: {}, synthesize, env: {}}), {code: 'UNSUPPORTED'});
});

test('voice direction is validated', () => {
  const project = (line) => ({schemaVersion: 1, brief: {}, assets: [], audio: {music: [], sfx: []}, transcripts: {}, timeline: {fps: 30, scenes: [{id: 's', duration: 4, layers: [], narration: [{id: 'n', text: 'x', ...line}]}]}});
  const about = (line) => validateDocument(project(line)).filter((p) => p.path.includes('narration.0')).map((p) => p.path.split('.').at(-1));
  assert.deepEqual(about({pitch: -3, intensity: 'high', emphasis: ['x']}), []);
  assert.deepEqual(about({pitch: 99, intensity: 'loud', emphasis: 'x'}), ['pitch', 'intensity', 'emphasis']);
});

test('Indic Parler is described the line, kept running between lines and reports failures', async (t) => {
  assert.equal(parlerDescription({voice: 'Neha', speed: 1.25, pitch: -1, intensity: 'high'}),
    'Neha speaks very expressively at a fast pace with a low pitch. The recording is of very high quality, with the voice sounding clear and very close up.');
  const dir = temp(t);
  const fake = path.join(dir, 'fake.mjs');
  writeFileSync(path.join(dir, 'one.wav'), wavFromPcm(Buffer.alloc(4800), 24_000));
  writeFileSync(fake, `import {copyFileSync, appendFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
appendFileSync(${JSON.stringify(path.join(dir, 'log'))}, 'start\\n');
for await (const line of createInterface({input: process.stdin})) {
  const r = JSON.parse(line);
  appendFileSync(${JSON.stringify(path.join(dir, 'log'))}, r.description + '\\n');
  if (r.text === 'bad') { console.log(JSON.stringify({ok: false, error: 'boom'})); continue; }
  copyFileSync(${JSON.stringify(path.join(dir, 'one.wav'))}, r.out);
  console.log(JSON.stringify({ok: true}));
}
`);
  const commands = [];
  const env = {DRISHYAFORGE_PARLER_PYTHON: 'python', DRISHYAFORGE_PARLER_MODEL: dir};
  assert.equal(voiceFromEnv('indic-parler', {}), null);
  const parler = voiceFromEnv('indic-parler', env, {start: (command, args, options) => (commands.push({command, args}), spawn(process.execPath, [fake], options))});
  assert.deepEqual(parler.deliveries, ['conversational']);
  assert.ok(voiceFromEnv('indic-parler', {...env, DRISHYAFORGE_PARLER_UNTESTED_EMOTIONS: 'yes'}).deliveries.includes('sad'));
  const speaker = createSpeaker({env, chain: [parler], cacheDir: path.join(dir, 'cache'), ledgerDir: dir});
  const one = await speaker.speak({text: 'કેમ છો', language: 'gu', voice: 'am_puck', pitch: 3, emphasis: ['કેમ']});
  assert.equal(one.take.rights.status, 'licensed');
  assert.deepEqual(one.warnings.map((w) => w.code), ['CONTROL_UNSUPPORTED']);
  const two = await speaker.speak({text: 'bad', language: 'hi'});
  assert.deepEqual([two.take, two.error.code], [null, 'PROVIDER_FAILED']);
  assert.match(commands[0].args[0], /indic_parler\.py$/);
  assert.equal(commands.length, 1, 'one process serves every line');
  const {readFileSync} = await import('node:fs');
  assert.match(readFileSync(path.join(dir, 'log'), 'utf8'), /^start\nYash speaks .* high pitch.*\nDivya speaks/);
});

test('the engine answers with the plan and what each language offers', async (t) => {
  const engine = createEngine({dir: path.join(temp(t), 'projects'), deps: {env: {}}});
  const {id} = engine.createProject({name: 'V'});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 's', duration: 4, narration: [{id: 'n', text: 'Hi', delivery: 'sad'}]}}]);
  const plan = await engine.voicePlan(id);
  assert.equal(plan.lines[0].unsupported[0].control, 'delivery');
  assert.deepEqual(Object.keys(plan.available), ['en', 'hi', 'gu']);
});
