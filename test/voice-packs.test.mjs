// The voice catalogue and its installer, with a stand-in server. No model is downloaded and nothing is spoken.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readdirSync, rmSync, truncateSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {installPack, installedPiperVoices, packDir, packState, verifyPack, voiceCatalogue} from '../engine/audio/voice-packs.mjs';
import {wavFromPcm} from '../engine/providers/files.mjs';
import {createSpeaker} from '../engine/providers/speak.mjs';
import {voiceFromEnv} from '../engine/providers/voice.mjs';
import {creditsFor, rightsDetail} from '../engine/assets/rights.mjs';

const temp = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-packs-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
};
const listed = (id) => voiceCatalogue().packs.find((p) => p.id === id);
/** Files of the listed sizes, so the pack counts as installed without its contents. */
const pretendInstalled = (id, env) => {
  const pack = listed(id);
  for (const f of pack.files) {
    const file = path.join(packDir(pack, env), f.path);
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(file, '');
    truncateSync(file, f.bytes);
  }
};

test('the catalogue pins every file and offers no non-commercial voice', () => {
  const {packs, excluded} = voiceCatalogue();
  assert.ok(packs.some((p) => p.language === 'gu' && p.engine === 'piper'));
  for (const pack of packs) {
    assert.equal(pack.commercialUse, true);
    assert.doesNotMatch(pack.licence, /NC/);
    for (const f of pack.files) {
      assert.match(f.sha256, /^[0-9a-f]{64}$/);
      assert.match(f.url, /^https:\/\/huggingface\.co\/[^/]+\/[^/]+\/resolve\/[0-9a-f]{40}\//);
      assert.ok(f.bytes > 0 && !f.path.includes('..') && !path.isAbsolute(f.path));
    }
  }
  assert.ok(excluded.some((e) => /mms/.test(e.voice)));
});

test('nothing is fetched without acceptance, and a file that is not the listed one is not kept', async (t) => {
  const env = {DRISHYAFORGE_ADDONS: temp(t)};
  let fetched = 0;
  const fetch = async () => (fetched++, new Response(Buffer.from('not the model')));
  await assert.rejects(installPack('gu-google-medium', {env, fetch}), {code: 'CONSENT_REQUIRED'});
  assert.equal(fetched, 0);
  await assert.rejects(installPack('gu-google-medium', {env, fetch, accept: true}), {code: 'CHECKSUM_FAILED'});
  const dir = packDir(listed('gu-google-medium'), env);
  assert.deepEqual(readdirSync(dir), []);
  assert.equal(packState(listed('gu-google-medium'), env), 'absent');
});

test('files that match their checksums are kept, not fetched twice, and verified', async (t) => {
  const engine = temp(t), env = {DRISHYAFORGE_ADDONS: temp(t)};
  const body = {'m.onnx': 'weights', 'MODEL_CARD': 'card'};
  const files = Object.entries(body).map(([name, text]) => ({path: name, url: `https://example.test/${name}`, bytes: Buffer.byteLength(text), sha256: createHash('sha256').update(text).digest('hex')}));
  mkdirSync(path.join(engine, 'addons/voices'), {recursive: true});
  writeFileSync(path.join(engine, 'addons/voices/models.json'), JSON.stringify({packs: [{id: 'tiny', engine: 'piper', language: 'gu', licence: 'CC0-1.0', credit: 'test', model: 'm.onnx', files}]}));
  const asked = [];
  const fetch = async (url) => (asked.push(url), new Response(body[url.split('/').at(-1)]));
  const made = await installPack('tiny', {engine, env, fetch, accept: true});
  assert.deepEqual([made.state, made.fetched], ['installed', 2]);
  assert.equal((await installPack('tiny', {engine, env, fetch, accept: true})).fetched, 0);
  assert.equal(asked.length, 2);
  assert.equal((await verifyPack('tiny', {engine, env})).ok, true);
  writeFileSync(path.join(made.dir, 'MODEL_CARD'), 'ward');
  assert.deepEqual((await verifyPack('tiny', {engine, env})).bad, ['MODEL_CARD']);
});

test('installed packs configure Piper, and their licence goes into the take', async (t) => {
  const env = {DRISHYAFORGE_ADDONS: temp(t), DRISHYAFORGE_PIPER_BIN: '/opt/piper'};
  assert.equal(voiceFromEnv('piper', env), null);
  pretendInstalled('gu-google-medium', env);
  pretendInstalled('en-joe-medium', env);
  assert.deepEqual(Object.keys(installedPiperVoices(env)).sort(), ['en', 'gu']);
  assert.deepEqual(Object.keys(installedPiperVoices({...env, DRISHYAFORGE_PIPER_PACKS: 'en-joe-medium'})), ['en']);
  const run = async (bin, args) => writeFileSync(args[args.indexOf('--output_file') + 1], wavFromPcm(Buffer.alloc(4800), 24_000));
  const piper = voiceFromEnv('piper', env, {run});
  assert.deepEqual(piper.languages.sort(), ['en', 'gu']);
  const dir = temp(t);
  const speaker = createSpeaker({env, chain: [piper], cacheDir: path.join(dir, 'cache'), ledgerDir: dir});
  const {take} = await speaker.speak({text: 'કેમ છો', language: 'gu'});
  assert.equal(take.rights.status, 'licensed');
  assert.match(take.rights.attribution, /CC-BY-SA-4\.0.*OpenSLR 78/);
  assert.equal(take.rights.terms.attributionRequired, true);
  assert.match(take.rights.sourcePage, /rhasspy\/piper-voices/);
  const credit = creditsFor({assets: [], audio: {}, timeline: {scenes: []}}, [{provider: 'piper', model: take.rights.model, voice: 'gu', rights: take.rights}]);
  assert.match(credit.text, /OpenSLR 78/);
  assert.equal(credit.items[0].required, true);
  assert.deepEqual(rightsDetail(take.rights, {commercial: true, modify: true, redistribute: true}).problems, []);
});
