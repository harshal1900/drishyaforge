// Outside media services with fake fetch only: nothing is sent, synthesised or rendered.
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {providerRoutes} from '../api/providers.mjs';
import {voiceCapabilities} from '../engine/audio/voice.mjs';
import {checkRights} from '../engine/assets/rights.mjs';
import {createEngine} from '../engine/index.mjs';
import {openLedger} from '../engine/providers/budget.mjs';
import {providerCommands} from '../engine/providers/cli.mjs';
import {wavFromPcm} from '../engine/providers/files.mjs';
import {request} from '../engine/providers/http.mjs';
import {createMediaService, projectMedia, setBillingHook} from '../engine/providers/index.mjs';
import {createSpeaker} from '../engine/providers/speak.mjs';
import {elevenLabsSpeech, openaiSpeech, voiceFromEnv} from '../engine/providers/voice.mjs';
import {addNarration} from '../engine/render/narration.mjs';

const temps = [];
const temp = () => { const d = mkdtempSync(path.join(tmpdir(), 'df-media-')); temps.push(d); return d; };
after(() => temps.forEach((d) => rmSync(d, {recursive: true, force: true})));

const code = (c) => (error) => error.code === c;
const KEY = 'sk-test-not-a-real-key';
const wav = wavFromPcm(Buffer.alloc(48_000), 24_000); // one second of silence
const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64)]);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const mp4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(32)]);
const reply = (body, type = 'application/json', status = 200, headers = {}) =>
  new Response(Buffer.isBuffer(body) ? body : JSON.stringify(body), {status, headers: {'content-type': type, ...headers}});

/** A fake fetch that records calls and answers from `answer(url, init)`. */
const fake = (answer) => {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({url: String(url), ...init, json: init.body ? JSON.parse(init.body) : undefined});
    return answer(String(url), init, calls.length);
  };
  return {fetch, calls};
};
const hooks = (verdict = {allowed: true, reservationId: 'r1'}) => {
  const seen = [];
  return {seen, reserve: async (x) => (seen.push(['reserve', x]), verdict), reconcile: async (x) => { seen.push(['reconcile', x]); }, release: async (x) => { seen.push(['release', x]); }};
};
const consented = {DRISHYAFORGE_MEDIA_CONSENT: 'send-media-requests'};
const eleven = {...consented, ELEVENLABS_API_KEY: KEY, DRISHYAFORGE_ELEVENLABS_MODEL: 'eleven_v3', DRISHYAFORGE_ELEVENLABS_VOICE_ID: 'voiceA', DRISHYAFORGE_ELEVENLABS_USD_PER_1K_CHARS: '0.1',
  DRISHYAFORGE_ELEVENLABS_MUSIC_USD_PER_MINUTE: '0.3', DRISHYAFORGE_VOICE_PROVIDERS: 'elevenlabs'};

test('speech requests follow the documented shapes and express only what the model can', async () => {
  const a = fake(() => reply(wav, 'audio/wav'));
  const openai = openaiSpeech({key: KEY, model: 'm', voice: 'coral', instructions: true, usdPer1kChars: '1', fetch: a.fetch});
  assert.equal((await openai.synthesize({text: 'Hi', voice: 'coral', delivery: 'whisper'})).seconds, 1);
  assert.equal(a.calls[0].url, 'https://api.openai.com/v1/audio/speech');
  assert.deepEqual([a.calls[0].json.response_format, a.calls[0].json.instructions, a.calls[0].redirect], ['wav', 'Whisper the whole line.', 'error']);

  const b = fake(() => reply(Buffer.alloc(48_000), 'audio/pcm'));
  const labs = elevenLabsSpeech({key: KEY, model: 'eleven_v3', voice: 'voiceA', usdPer1kChars: '1', fetch: b.fetch});
  assert.equal((await labs.synthesize({text: 'Hi', voice: 'voiceA', delivery: 'excited'})).seconds, 1);
  assert.match(b.calls[0].url, /\/v1\/text-to-speech\/voiceA\?output_format=pcm_24000$/);
  assert.equal(b.calls[0].json.text, '[excited] Hi');
  assert.equal(b.calls[0].headers['xi-api-key'], KEY);
  assert.deepEqual(elevenLabsSpeech({key: KEY, model: 'eleven_multilingual_v2', voice: 'v'}).deliveries, ['conversational']);
  assert.ok(!labs.deliveries.includes('sad'));
});

test('an OpenAI key is never sent to another host, and a local server needs no consent or price', () => {
  const env = {OPENAI_API_KEY: KEY, DRISHYAFORGE_SPEECH_MODEL: 'm', DRISHYAFORGE_SPEECH_VOICE: 'v', DRISHYAFORGE_SPEECH_BASE_URL: 'https://speech.example/v1'};
  assert.equal(voiceFromEnv('openai-speech', env), null);
  const local = voiceFromEnv('openai-speech', {...env, DRISHYAFORGE_SPEECH_BASE_URL: 'http://127.0.0.1:8880/v1'});
  assert.deepEqual([local.remote, local.cost('hello')], [false, 0]);
  assert.throws(() => voiceFromEnv('openai-speech', {...env, DRISHYAFORGE_SPEECH_BASE_URL: 'http://speech.example/v1'}), code('PROVIDER_CONFIG'));
  assert.equal(voiceCapabilities('elevenlabs', {env: eleven}).deliveries.whisper.supported, true);
  assert.equal(voiceCapabilities('elevenlabs', {env: {}}).available, false);
});

test('retries are bounded, a paid POST is not repeated after a server error, and errors hold no secrets', async () => {
  const sleep = async () => {};
  const broken = fake(() => reply({error: KEY}, 'application/json', 500));
  await assert.rejects(request('https://api.example/x', {method: 'POST', fetch: broken.fetch, sleep}), (e) => e.status === 500 && e.billable === true && !e.message.includes(KEY));
  assert.equal(broken.calls.length, 1);
  const busy = fake(() => reply({}, 'application/json', 429));
  await assert.rejects(request(`https://api.example/x?key=${KEY}`, {method: 'POST', retries: 50, fetch: busy.fetch, sleep}), (e) => e.billable === false && !e.message.includes(KEY));
  assert.equal(busy.calls.length, 4);
  const wrong = fake(() => reply({}, 'text/html'));
  await assert.rejects(request('https://api.example/x', {fetch: wrong.fetch, sleep}), code('PROVIDER_FAILED'));
  const big = fake(() => reply(Buffer.alloc(100), 'application/json'));
  await assert.rejects(request('https://api.example/x', {maxBytes: 10, fetch: big.fetch, sleep}), code('PROVIDER_FAILED'));
});

test('nothing chargeable runs without consent, a price, an accepted estimate and room in the budget', async () => {
  const net = fake(() => reply(mp3, 'audio/mpeg'));
  const music = (env, extra = {}) => createMediaService({env, dir: temp(), fetch: net.fetch, ...extra});
  const ask = {kind: 'music', prompt: 'calm piano', seconds: 60};
  await assert.rejects(music({...eleven, DRISHYAFORGE_MEDIA_CONSENT: ''}).generate(ask, {consent: true, maxUsd: 1}), code('CONSENT_REQUIRED'));
  await assert.rejects(music(eleven).generate(ask, {maxUsd: 1}), code('CONSENT_REQUIRED'));
  assert.equal(music(eleven).estimate(ask).estimatedUsd, 0.3);
  await assert.rejects(music(eleven).generate(ask, {consent: true}), code('APPROVAL_REQUIRED'));
  await assert.rejects(music({...eleven, DRISHYAFORGE_ELEVENLABS_MUSIC_USD_PER_MINUTE: ''}).generate(ask, {consent: true, maxUsd: 9}), code('PROVIDER_CONFIG'));
  await assert.rejects(music({...eleven, DRISHYAFORGE_MEDIA_MAX_COST_USD: '0.1'}).generate(ask, {consent: true, maxUsd: 1}), code('BUDGET_EXCEEDED'));
  await assert.rejects(music({...eleven, DRISHYAFORGE_MEDIA_BUDGET_USD: '0'}).generate(ask, {consent: true, maxUsd: 1}), code('BUDGET_EXCEEDED'));
  await assert.rejects(music({...eleven, DRISHYAFORGE_BILLING_REQUIRED: 'yes'}).generate(ask, {consent: true, maxUsd: 1}), code('NOT_ENTITLED'));
  const none = hooks({allowed: false, reason: 'out of credits'});
  const dir = temp();
  await assert.rejects(createMediaService({env: eleven, dir, fetch: net.fetch, billing: none}).generate(ask, {consent: true, maxUsd: 1}), code('QUOTA_EXCEEDED'));
  assert.equal(openLedger(dir).spent(), 0);
  assert.equal(net.calls.length, 0, 'no request was made');
});

test('the billing hook is reserved, then reconciled or released, and music is labelled AI-generated', async () => {
  const net = fake((url, init, n) => (n === 1 ? reply(mp3, 'audio/mpeg') : n === 2 ? reply({}, 'application/json', 401) : reply({}, 'application/json', 500)));
  const billing = hooks();
  const dir = temp();
  const service = createMediaService({env: {...eleven, DRISHYAFORGE_ELEVENLABS_TERMS: 'commercial,modify,redistribute'}, dir, fetch: net.fetch, billing, sleep: async () => {}});
  const ask = {kind: 'music', prompt: 'calm piano', seconds: 60};
  const made = await service.generate(ask, {consent: true, maxUsd: 0.3});
  assert.match(path.basename(made.file), /^ai-music-.*\.mp3$/);
  assert.deepEqual([made.rights.aiGenerated, made.rights.status, checkRights(made.rights).ok], [true, 'licensed', true]);
  assert.ok(!JSON.stringify(made.rights).includes('calm piano'));
  assert.deepEqual([net.calls[0].json.music_length_ms, net.calls[0].json.force_instrumental], [60_000, true]);
  assert.deepEqual(billing.seen.map(([k]) => k), ['reserve', 'reconcile']);
  assert.deepEqual([billing.seen[1][1].actualUsd, billing.seen[1][1].estimated, billing.seen[1][1].reservationId], [0.3, true, 'r1']);
  await assert.rejects(service.generate(ask, {consent: true, maxUsd: 1}), code('PROVIDER_FAILED'));
  assert.equal(billing.seen.at(-1)[0], 'release', 'a refused request costs nothing');
  await assert.rejects(service.generate(ask, {consent: true, maxUsd: 1}), code('PROVIDER_FAILED'));
  assert.deepEqual([billing.seen.at(-1)[0], billing.seen.at(-1)[1].outcome], ['reconcile', 'unknown'], 'a server error may have been charged');
  assert.equal(openLedger(dir).spent(), 0.6);
  assert.ok(!readFileSync(path.join(dir, 'ledger.json'), 'utf8').includes(KEY));
});

test('narration falls back by capability, warns, and reuses finished takes', async () => {
  const net = fake(() => reply(Buffer.alloc(48_000), 'audio/pcm'));
  const cacheDir = temp(), ledgerDir = temp();
  const speaker = () => createSpeaker({env: eleven, cacheDir, ledgerDir, fetch: net.fetch});
  const line = {text: 'Hello', voice: 'am_puck', delivery: 'whisper', speed: 1};
  assert.equal(speaker().estimate(line).usd, 0.0005);
  const first = await speaker().speak(line);
  assert.deepEqual([first.take.delivery, first.take.reused, first.warnings.length, first.take.rights.status], ['whisper', false, 0, 'unverified']);
  assert.equal((await speaker().speak(line)).take.reused, true);
  assert.equal(speaker().estimate(line).usd, 0);
  assert.equal(net.calls.length, 1);
  const sad = await speaker().speak({...line, delivery: 'sad', speed: 2});
  assert.deepEqual(sad.warnings.map((w) => w.code), ['DELIVERY_UNSUPPORTED', 'SPEED_LIMITED']);

  const refused = fake(() => reply({}, 'application/json', 401));
  const failing = createSpeaker({env: eleven, cacheDir: temp(), ledgerDir: temp(), fetch: refused.fetch});
  assert.equal((await failing.speak(line)).take, null);
  assert.equal((await failing.speak({...line, text: 'Again'})).take, null);
  assert.equal(refused.calls.length, 1, 'a rejected key is not retried for every line');
});

const doc = (lines) => ({brief: {language: 'en', narration: {mode: 'tts', voice: 'am_puck', speed: 1}}, assets: [], timeline: {scenes: [{id: 'a', duration: 8, narration: lines}]}});

test('the render step records with the service and leaves the rest to the local voice', async () => {
  const workDir = temp(), stageDir = temp(), made = temp(), dir = temp();
  writeFileSync(path.join(made, 'cloud.wav'), wav);
  writeFileSync(path.join(dir, 'v0-000.wav'), wav);
  const speaker = {providers: [{id: 'elevenlabs'}], speak: async (line) => (line.text === 'one'
    ? {take: {file: path.join(made, 'cloud.wav'), seconds: 1, provider: 'elevenlabs', rights: {aiGenerated: true}}, warnings: []}
    : {take: null, warnings: [{code: 'VOICE_FALLBACK', message: 'x was not used'}]})};
  let asked;
  const synthesize = async ({spec}) => { asked = spec; return {dir, narration: {scenes: {a: [{file: 'v0-000.wav', seconds: 2}]}}}; };
  const files = {};
  const original = doc([{id: 'l1', text: 'one'}, {id: 'l2', text: 'two', voice: 'cloudVoice', delivery: 'sad'}]);
  const {doc: timed, warnings} = await addNarration({doc: original, workDir, stageDir, files, synthesize, speaker});
  assert.deepEqual(asked.scenes[0].dialogue.map((d) => d.say), ['two']);
  assert.deepEqual(timed.timeline.scenes[0].narration.map((l) => l.seconds), [1, 2]);
  assert.equal(Object.keys(files).length, 2);
  assert.equal(timed.assets[0].rights.aiGenerated, true);
  assert.deepEqual(warnings.map((w) => w.code).sort(), ['AI_VOICE', 'DELIVERY_UNSUPPORTED', 'VOICE_FALLBACK', 'VOICE_FALLBACK']);
  assert.equal(original.assets.length, 0);
});

const engineFor = () => createEngine({dir: temp(), deps: {inspect: async (file) => ({kind: /\.(wav|mp3)$/.test(file) ? 'audio' : file.endsWith('.mp4') ? 'video' : 'image', width: 10, height: 10, duration: 1})}});
const lookup = async () => [{address: '93.184.216.34', family: 4}];

test('stock results keep their licence, are cached, and download only from known public hosts', async () => {
  const body = {photos: [{id: 7, url: 'https://www.pexels.com/photo/7', photographer: 'Ann', alt: 'a hill', src: {large2x: 'https://images.pexels.com/7.png', tiny: 'https://images.pexels.com/7-tiny.png'}},
    {id: 8, url: 'https://www.pexels.com/photo/8', photographer: 'Bo', src: {large2x: 'https://evil.example/8.png'}}]};
  const api = fake(() => reply(body));
  const assets = fake(() => ({status: 200, headers: {get: (n) => ({'content-type': 'image/png'})[n] ?? null}, body: [png]}));
  const dir = temp(), env = {...consented, PEXELS_API_KEY: KEY};
  const service = createMediaService({env, dir, fetch: api.fetch, assetFetch: assets.fetch, lookup});
  await assert.rejects(service.search('hill', {provider: 'pexels'}), code('CONSENT_REQUIRED'));
  const found = await service.search('hill', {provider: 'pexels', consent: true});
  assert.equal(checkRights(found.results[0].rights).ok, true);
  assert.equal(found.results[0].downloadUrl, undefined);
  assert.deepEqual(found.results.map((r) => [r.thumbnail, r.thumbnailUrl]), [[true, undefined], [false, undefined]]);
  assert.equal((await service.thumbnail(found.results[0].ref)).type, 'image/png');
  await assert.rejects(service.thumbnail(found.results[1].ref), code('NOT_FOUND'));
  assert.equal((await service.search('hill', {provider: 'pexels'})).cached, true);
  assert.equal(api.calls.length, 1);
  assert.ok(!readFileSync(path.join(dir, 'search.json'), 'utf8').includes(KEY));

  const engine = engineFor(), project = engine.createProject({name: 'P'});
  const media = projectMedia(service, engine, project.id);
  const added = await media.add(found.results[0].ref, {consent: true});
  assert.deepEqual([added.asset.origin, added.asset.rights.provider, added.asset.file], ['stock', 'pexels', undefined]);
  await assert.rejects(media.add(found.results[1].ref, {consent: true}), code('FETCH_REFUSED'));
  await assert.rejects(media.add('pexels:image:999', {consent: true}), code('NOT_FOUND'));
  const private_ = createMediaService({env, dir, assetFetch: assets.fetch, lookup: async () => [{address: '10.0.0.1', family: 4}]});
  await assert.rejects(private_.fetchStock(found.results[0].ref, {consent: true}), code('FETCH_REFUSED'));
});

test('pictures import with provenance; video is polled, bounded and reconciled once', async () => {
  const env = {...consented, DRISHYAFORGE_IMAGE_BASE_URL: 'https://openrouter.ai/api/v1', DRISHYAFORGE_IMAGE_MODEL: 'some/image', OPENROUTER_API_KEY: KEY,
    DRISHYAFORGE_IMAGE_USD_PER_IMAGE: '0.05', DRISHYAFORGE_VIDEO_MODEL: 'some/video', DRISHYAFORGE_VIDEO_USD_PER_SECOND: '0.1'};
  let state = 'pending';
  const net = fake((url) => {
    if (url.endsWith('/images/generations')) return reply({data: [{b64_json: png.toString('base64')}], usage: {cost: 0.04}});
    if (url.endsWith('/videos')) return reply({id: 'job-1', status: 'pending'}, 'application/json', 202);
    if (url.includes('/content')) return reply(mp4, 'video/mp4');
    return reply({id: 'job-1', status: state, ...(state === 'completed' ? {unsigned_urls: ['https://openrouter.ai/api/v1/videos/job-1/content?index=0'], usage: {cost: 0.45}} : {})});
  });
  const billing = hooks(), dir = temp();
  let clock = Date.parse('2026-12-23T00:00:00Z');
  const service = createMediaService({env, dir, fetch: net.fetch, billing, now: () => new Date(clock).toISOString()});
  const engine = engineFor(), project = engine.createProject({name: 'P'}), other = engine.createProject({name: 'Q'});
  const media = projectMedia(service, engine, project.id);

  const picture = await media.generate({kind: 'image', prompt: 'a hill', aspect: 'vertical'}, {consent: true, maxUsd: 0.05});
  assert.deepEqual([picture.asset.origin, picture.asset.rights.aiGenerated, picture.asset.rights.status, picture.costUsd], ['ai-generated', true, 'unverified', 0.04]);
  assert.equal(net.calls[0].json.aspect_ratio, '9:16');

  const started = await media.generate({kind: 'video', prompt: 'waves', seconds: 5}, {consent: true, maxUsd: 0.5});
  assert.equal(started.state, 'pending');
  assert.equal((await media.job(started.jobId, {consent: true})).state, 'pending');
  await assert.rejects(projectMedia(service, engine, other.id).job(started.jobId, {consent: true}), code('NOT_FOUND'));
  state = 'completed';
  const done = await media.job(started.jobId, {consent: true});
  assert.deepEqual([done.state, done.costUsd, done.remoteId, done.held], ['done', 0.45, undefined, undefined]);
  assert.equal(engine.getProject(project.id).doc.assets.length, 2);
  const calls = net.calls.length;
  assert.equal((await media.job(started.jobId, {consent: true})).state, 'done');
  assert.equal(net.calls.length, calls, 'a finished job is not polled again');
  assert.equal(billing.seen.filter(([k]) => k === 'reconcile').length, 2);

  state = 'in_progress';
  const slow = await media.generate({kind: 'video', prompt: 'more', seconds: 5}, {consent: true, maxUsd: 0.5});
  clock += 3 * 3600 * 1000;
  assert.equal((await media.job(slow.jobId, {consent: true})).state, 'abandoned');
  assert.equal(billing.seen.at(-1)[1].outcome, 'unknown');
  assert.ok(Math.abs(openLedger(dir).spent() - 0.99) < 1e-9);
});

test('a worker can set the hook for its process', async (t) => {
  const billing = hooks();
  setBillingHook(billing);
  t.after(() => setBillingHook(null));
  const net = fake(() => reply(mp3, 'audio/mpeg'));
  await createMediaService({env: eleven, dir: temp(), fetch: net.fetch}).generate({kind: 'music', prompt: 'x', seconds: 60}, {consent: true, maxUsd: 1});
  assert.equal(billing.seen.length, 2);
});

test('hosted routes need the customer hook and keep each tenant apart; the CLI passes consent and maxUsd on', async () => {
  const seen = [];
  const routes = providerRoutes({route: (method, pattern, handler) => ({method, pattern, handler}), body: async () => ({kind: 'music'}), P: '([^/]+)',
    create: (options) => (seen.push(options), {status: () => 'status'})});
  const status = routes.find((r) => r.pattern.endsWith('/providers') && r.pattern.startsWith('projects'));
  const root = temp();
  const ctx = {hosted: true, env: {}, user: {tenantId: 't1'}, engine: {getProject: () => ({}), projectDir: () => path.join(root, 't1', 'projects', 'p')}};
  assert.throws(() => status.handler(ctx, 'p'), code('NOT_ENTITLED'));
  assert.throws(() => status.handler({...ctx, billingFor: () => null}, 'p'), code('NOT_ENTITLED'));
  status.handler({...ctx, billingFor: () => hooks()}, 'p');
  assert.equal(seen.at(-1).dir, path.join(root, 't1', 'projects', '.providers'));
  assert.throws(() => routes[0].handler(ctx), code('NOT_FOUND'));

  const file = path.join(temp(), 'r.json');
  writeFileSync(file, JSON.stringify({kind: 'music', prompt: 'x'}));
  let got;
  const create = () => ({generate: async (request, options) => { got = {request, options}; return {state: 'pending', jobId: 'j'}; }});
  const engine = {getProject: () => ({})};
  await providerCommands(engine, ['generate', 'p', file, '--max-usd', '0.2', '--consent'], {create})();
  assert.deepEqual([got.options.consent, got.options.maxUsd, got.options.projectId], [true, 0.2, 'p']);
  assert.equal(providerCommands(engine, ['nonsense']), undefined);
});

test('interactive speech never falls back to a service whose price was not accepted', async () => {
  const net = fake((url) => (url.includes('elevenlabs') ? reply({}, 'application/json', 500) : reply(wav, 'audio/wav')));
  const env = {...eleven, DRISHYAFORGE_VOICE_PROVIDERS: 'elevenlabs,openai-speech', OPENAI_API_KEY: KEY, DRISHYAFORGE_SPEECH_MODEL: 'm', DRISHYAFORGE_SPEECH_VOICE: 'v', DRISHYAFORGE_SPEECH_USD_PER_1K_CHARS: '100'};
  const service = createMediaService({env, dir: temp(), fetch: net.fetch});
  await assert.rejects(service.generate({kind: 'voice', prompt: 'Hello'}, {consent: true, maxUsd: 0.001}), code('PROVIDER_FAILED'));
  assert.equal(net.calls.length, 1);
  const refused = createMediaService({env, dir: temp(), fetch: net.fetch, billing: hooks({allowed: false, reason: 'no credits'})});
  await assert.rejects(refused.generate({kind: 'voice', prompt: 'Hello'}, {consent: true, maxUsd: 0.001}), code('QUOTA_EXCEEDED'));
});
