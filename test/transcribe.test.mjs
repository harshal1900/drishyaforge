// Speech recognition with a fake fetch: nothing is sent, and the "recording" is a few bytes of text.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createEngine} from '../engine/index.mjs';
import {createMediaService, projectMedia} from '../engine/providers/index.mjs';

test('a transcript needs consent, an accepted price and credits, and is saved as a revision', async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'df-asr-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const engine = createEngine({dir: path.join(dir, 'projects'), deps: {inspect: async () => ({kind: 'audio', duration: 120, hasAudio: true})}});
  const {id} = engine.createProject({name: 'p'});
  const file = path.join(dir, 'talk.wav');
  writeFileSync(file, 'not really sound');
  const {asset} = await engine.importAsset(id, file, {rights: {status: 'owned'}});

  const sent = [], events = [];
  const fetch = async (url, options) => {
    sent.push({url, options});
    return new Response(JSON.stringify({words: [{word: 'Hello', start: 0, end: 0.4}, {word: 'there.', start: 0.4, end: 0.9}], usage: {type: 'duration', seconds: 90}}), {headers: {'content-type': 'application/json'}});
  };
  let allow = false;
  const billing = {reserve: async (r) => { events.push(['reserve', r.kind, r.estimatedUsd]); return {allowed: allow, reason: 'no credits'}; }, reconcile: async (r) => { events.push(['reconcile', r.actualUsd]); }};
  const env = {DRISHYAFORGE_MEDIA_CONSENT: 'send-media-requests', DRISHYAFORGE_TRANSCRIBE_MODEL: 'whisper-1', OPENAI_API_KEY: 'test-key', DRISHYAFORGE_TRANSCRIBE_USD_PER_MINUTE: '0.1'};
  const media = projectMedia(createMediaService({env, fetch, billing, dir: path.join(dir, 'spend')}), engine, id);

  assert.equal(media.transcriptionEstimate(asset.id).estimatedUsd, 0.2);
  await assert.rejects(media.transcribe(asset.id, {maxUsd: 1}), {code: 'CONSENT_REQUIRED'});
  await assert.rejects(media.transcribe(asset.id, {consent: true}), {code: 'APPROVAL_REQUIRED'});
  await assert.rejects(media.transcribe(asset.id, {consent: true, maxUsd: 1}), {code: 'QUOTA_EXCEEDED'});
  assert.equal(sent.length, 0);
  allow = true;
  const made = await media.transcribe(asset.id, {consent: true, maxUsd: 1, language: 'en'});
  assert.equal(sent[0].url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(sent[0].options.body.get('response_format'), 'verbose_json');
  assert.deepEqual(sent[0].options.body.getAll('timestamp_granularities[]'), ['word', 'segment']);
  assert.ok(Math.abs(events.at(-1)[1] - 0.15) < 1e-9);
  assert.equal(made.segments[0].text, 'Hello there.');
  assert.equal(engine.getProject(id).revision, made.revision);
  assert.equal(engine.getProject(id).doc.transcripts[asset.id]?.segments?.length ?? engine.getProject(id).doc.transcripts.length, 1);
});
