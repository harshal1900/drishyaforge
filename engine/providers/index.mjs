// The one service the REST API, MCP server and command line use for outside media. It enforces, in this order:
// consent, an estimate the caller has accepted, the local limits, the billing hook, then the request.
import {createHash, randomBytes} from 'node:crypto';
import {existsSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync} from 'node:fs';
import path from 'node:path';
import {ws} from '../../scripts/lib/workspace.mjs';
import {safeFetch} from '../assets/net.mjs';
import {screeningFromEnv} from '../assets/screen.mjs';
import {kokoroInstalled} from '../audio/voice.mjs';
import {narrationEstimate} from '../render/narration.mjs';
import {sourcePath} from '../render/preflight.mjs';
import {EngineError} from '../schema.mjs';
import {writeJson} from '../store.mjs';
import {isInside} from '../limits.mjs';
import {TAG} from '../owner.mjs';
import {recordUsage} from '../usage.mjs';
import {acquire, acquireSync} from '../render/lock.mjs';
import {close, hold, ledgerDirFromEnv, limitsFromEnv, MEDIA_CONSENT, openLedger, requireConsent, spend} from './budget.mjs';
import {save} from './files.mjs';
import {GENERATOR_KINDS, generatorFromEnv} from './generators.mjs';
import {generatedRights, termsFrom} from './rights.mjs';
import {restrictRights} from '../assets/rights.mjs';
import {createSpeaker} from './speak.mjs';
import {AUDIO_TYPES, MAX_UPLOAD, transcriberFromEnv, unavailable} from './transcribe.mjs';
import {stockFromEnv} from './stock.mjs';
import {VOICE_IDS, voiceFromEnv} from './voice.mjs';

export {setBillingHook} from './budget.mjs';

export const STOCK_IDS = ['openverse', 'wikimedia', 'freesound', 'pexels', 'pixabay'];
export const KINDS = ['voice', ...GENERATOR_KINDS];
const ASPECTS = ['landscape', 'portrait', 'vertical', 'square'];
const CACHE_MS = 24 * 3600 * 1000; // Pixabay asks for this; it suits the others too
const MAX_POLLS = 240;
const MAX_JOB_MS = 2 * 3600 * 1000;
const TYPES = {
  image: {'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif'},
  video: {'video/mp4': '.mp4'},
  audio: {'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'application/ogg': '.ogg', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/flac': '.flac'},
};
const MAX_BYTES = {image: 32 * 1024 ** 2, video: 256 * 1024 ** 2, audio: 64 * 1024 ** 2};

/** A voice service's largest answer, kept once as a reusable take and once staged for import. */
const VOICE_ROOM = 2 * 64 * 1024 ** 2;
/** What a hosted customer's reusable voice takes may occupy; they count against that customer's quota. */
export const VOICE_CACHE_BYTES = 256 * 1024 ** 2;

/** Drops the least recently used takes until the rest fit. A take's note goes before its sound, never after. */
export const pruneVoice = (dir, maxBytes = VOICE_CACHE_BYTES) => {
  if (!existsSync(dir)) return;
  const takes = new Map();
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
    try {
      const file = path.join(dir, path.basename(JSON.parse(readFileSync(path.join(dir, name), 'utf8')).file));
      const note = statSync(path.join(dir, name)), sound = statSync(file);
      const take = takes.get(file) ?? {file, notes: [], bytes: sound.size, used: sound.mtimeMs};
      take.notes.push(path.join(dir, name));
      take.used = Math.max(take.used, note.mtimeMs);
      takes.set(file, take);
    } catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
  }
  let total = [...takes.values()].reduce((sum, t) => sum + t.bytes, 0);
  for (const take of [...takes.values()].sort((a, b) => a.used - b.used)) {
    if (total <= maxBytes) break;
    for (const file of [...take.notes, take.file]) rmSync(file, {force: true});
    total -= take.bytes;
  }
};

const bad = (message) => new EngineError('BAD_REQUEST', message);
const read = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);

/**
 * `dir` holds the spending record, search results and pending jobs; a hosted service passes one per customer,
 * together with a `billing` hook bound to that customer (see budget.mjs). `deps` are for tests.
 */
export const createMediaService = ({env = process.env, dir, billing, fetch, assetFetch, lookup, sleep, now = () => new Date().toISOString()} = {}) => {
  // One spending record with renders, reviews and planning, or a cap over all of them would be counted in two
  // halves. A caller that names a folder (one per hosted customer) keeps its record there.
  const ledgerDir = dir ?? ledgerDirFromEnv(env);
  dir ??= ws('providers');
  const limits = limitsFromEnv(env);
  const deps = {fetch, sleep, timeoutMs: limits.timeoutMs};
  const account = () => ({ledger: openLedger(ledgerDir, {now}), limits, billing, env});
  const staging = path.join(dir, 'staging');
  const searchFile = path.join(dir, 'search.json');
  const jobsFile = path.join(dir, 'jobs.json');

  const allowed = (consent, what, remote = true) => {
    if (!remote) return;
    if (consent !== true) throw new EngineError('CONSENT_REQUIRED', `confirm that ${what} may be sent to the provider`);
    requireConsent(env, what);
  };
  const stock = (id) => {
    if (!STOCK_IDS.includes(id)) throw bad(`choose a stock provider from: ${STOCK_IDS.join(', ')}`);
    const found = stockFromEnv(id, env, {...deps, assetFetch, lookup, now});
    if (!found) throw new EngineError('UNAVAILABLE', `${id} is not configured`);
    return found;
  };

  const voice = (id) => {
    const order = id ? [id] : String(env.DRISHYAFORGE_VOICE_PROVIDERS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const chain = order.map((p) => voiceFromEnv(p, env, deps)).filter(Boolean);
    if (!chain.length) throw new EngineError('UNAVAILABLE', 'no voice service is configured; the built-in local voice narrates during a render');
    return chain;
  };

  /** Checked parameters, the adapter and the estimated charge. Nothing is sent. */
  const prepare = ({kind, prompt, provider, seconds, aspect, instrumental, loop, voice: name, delivery, speed, assetId} = {}) => {
    if (!KINDS.includes(kind)) throw bad(`kind must be one of: ${KINDS.join(', ')}`);
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > (kind === 'voice' ? 2000 : 4000)) throw bad('give a text of at most 4000 characters (2000 for voice)');
    if (aspect !== undefined && !ASPECTS.includes(aspect)) throw bad(`aspect must be one of: ${ASPECTS.join(', ')}`);
    if (assetId !== undefined && kind !== 'video') throw bad('only a video can be made from a picture');
    if (kind === 'voice') {
      const chain = voice(provider);
      const line = {text: prompt, voice: name, delivery, speed};
      const {provider: first, usd} = createSpeaker({env, chain, cacheDir: path.join(dir, 'voice'), ledgerDir}).estimate(line);
      // Only the estimated service is used here: a fallback could charge more than the amount accepted.
      const only = chain.filter((p) => p.id === first);
      return {kind, provider: first, model: only[0]?.model, line, chain: only, usd: usd ?? NaN, remote: only.some((p) => p.remote)};
    }
    const adapter = generatorFromEnv(kind, env, deps, provider);
    if (!adapter || (provider && provider !== adapter.id)) throw new EngineError('UNAVAILABLE', `no ${kind} provider${provider ? ` "${provider}"` : ''} is configured`);
    if (kind === 'video' && !adapter.inputs.includes(assetId === undefined ? 'text' : 'image')) {
      throw new EngineError('UNSUPPORTED', `${adapter.id} is not set up to make video from ${assetId === undefined ? 'words alone; choose a picture' : 'a picture'}`);
    }
    const params = {prompt, aspect, instrumental, loop};
    if (adapter.seconds) {
      params.seconds = seconds ?? adapter.seconds.default;
      if (!(params.seconds >= adapter.seconds.min && params.seconds <= adapter.seconds.max)) throw bad(`seconds must be from ${adapter.seconds.min} to ${adapter.seconds.max}`);
    }
    return {kind, provider: adapter.id, model: adapter.model, adapter, params, usd: adapter.cost(params), remote: adapter.remote};
  };

  /** The caller must have seen the estimate: `maxUsd` covers it, or nothing is sent. */
  const accept = (plan, maxUsd) => {
    if (plan.usd === 0) return;
    if (!Number.isFinite(plan.usd)) throw new EngineError('PROVIDER_CONFIG', `no price is configured for ${plan.provider} ${plan.kind}, so it cannot run under a budget`);
    if (!(maxUsd >= plan.usd)) throw new EngineError('APPROVAL_REQUIRED', `this is estimated at $${plan.usd.toFixed(4)}; accept it by passing maxUsd of at least that amount`);
  };

  /** A clip made from a picture is bound by that picture's terms too, and is never cleared by a picture that is not. */
  const rightsFor = (adapter, prompt, source) => {
    const made = generatedRights({provider: adapter.id, model: adapter.model, input: prompt, type: adapter.type,
      terms: termsFrom(env[adapter.terms.env]), termsUrl: adapter.terms.url, now: now()});
    if (!source) return made;
    const from = {derivedFrom: {assetId: source.assetId, sha256: source.sha256}, modifications: ['animated by a video model']};
    if (!source.rights || source.rights.status === 'unverified') {
      const {license, terms, evidence, ...rest} = made;
      return {...rest, ...from, status: 'unverified', limitations: [...made.limitations, 'made from a picture whose rights are not recorded']};
    }
    return {...restrictRights(made, source.rights), ...from};
  };

  const result = (data, extension, kind, rights, costUsd, into = staging) => ({
    state: 'done', ...save(into, data, {prefix: `ai-${kind}`, extension}), kind, rights, origin: 'ai-generated', aiGenerated: true, ...(costUsd >= 0 ? {costUsd} : {}),
  });

  const jobs = () => read(jobsFile, {jobs: {}}).jobs;
  // All jobs share one file, so two processes saving different jobs take turns or one record would be lost.
  const saveJob = (job) => {
    const release = acquireSync(dir, 'jobs');
    try { writeJson(jobsFile, {jobs: {...jobs(), [job.id]: job}}); } finally { release(); }
  };
  const publicJob = ({remoteId, held, ...job}) => job;

  return {
    dir,
    /** Keeps the reusable voice takes of this folder within `maxBytes`. */
    trim: (maxBytes) => pruneVoice(path.join(dir, 'voice'), maxBytes),
    // For estimates of a render's narration: a render has its own cache, so takes made here do not lower its price.
    speaker: () => createSpeaker({env, billing, fetch, sleep, ledgerDir, now}),

    status() {
      const price = (adapter, params) => { const usd = adapter.cost(params); return Number.isFinite(usd) ? usd : null; };
      const videoInfo = (a) => (a.kind === 'video' ? {inputs: a.inputs, license: a.license, cancellable: !!a.cancel} : {});
      return {
        consent: env.DRISHYAFORGE_MEDIA_CONSENT === MEDIA_CONSENT,
        limits: {maxRequestUsd: limits.maxRequestUsd, budgetUsd: limits.budgetUsd, period: limits.period}, spentUsd: openLedger(ledgerDir, {now}).spent(limits.period),
        screening: screeningFromEnv(env).report,
        stock: STOCK_IDS.map((id) => { const found = stockFromEnv(id, env, {}); return {id, configured: !!found, kinds: found?.kinds ?? [], paid: false}; }),
        voice: [...VOICE_IDS.map((id) => {
          const p = voiceFromEnv(id, env, {});
          return {id, configured: !!p, ...(p ? {remote: p.remote, model: p.model, deliveries: p.deliveries, priced: Number.isFinite(p.cost('x'))} : {})};
        }), {id: 'kokoro', configured: kokoroInstalled(), remote: false, deliveries: ['conversational'], note: 'built-in local voice, used last'}],
        voiceOrder: String(env.DRISHYAFORGE_VOICE_PROVIDERS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
        generation: GENERATOR_KINDS.map((kind) => {
          const a = generatorFromEnv(kind, env, {});
          return {kind, configured: !!a, ...(a ? {id: a.id, model: a.model, remote: a.remote, async: !!a.async, priced: price(a, {seconds: a.seconds?.default}) !== null, ...videoInfo(a)} : {})};
        }),
      };
    },

    /** What recognising `seconds` of sound would cost. Nothing is sent. */
    transcriptionEstimate(seconds) {
      const adapter = transcriberFromEnv(env, deps);
      if (!adapter) throw unavailable();
      const usd = adapter.cost(seconds);
      return {kind: 'transcription', provider: adapter.id, model: adapter.model, estimatedUsd: Number.isFinite(usd) ? usd : null, chargeable: usd !== 0, basis: 'the price configured on this installation'};
    },

    async transcribe(file, {seconds, language, consent, maxUsd, signal, projectId} = {}) {
      const adapter = transcriberFromEnv(env, deps);
      if (!adapter) throw unavailable();
      if (language !== undefined && !/^[a-z]{2,3}$/.test(language)) throw bad('language must be an ISO 639 code such as "en"');
      const extension = path.extname(file).toLowerCase();
      if (!Object.hasOwn(AUDIO_TYPES, extension) || statSync(file).size > MAX_UPLOAD) throw new EngineError('UNSUPPORTED', 'the service takes common audio files up to 25 MB; extract or shorten the sound first');
      const usd = adapter.cost(seconds);
      allowed(consent, 'the recording', adapter.remote);
      accept({kind: 'transcription', provider: adapter.id, usd}, maxUsd);
      const made = await spend(account(), {provider: adapter.id, kind: 'transcription', usd, project: projectId}, () => adapter.transcribe({data: readFileSync(file), extension, language, signal}));
      return {provider: adapter.id, model: adapter.model, ...(Number.isFinite(usd) ? {estimatedUsd: usd} : {}), segments: made.segments, ...(made.costUsd >= 0 ? {costUsd: made.costUsd} : {})};
    },

    estimate(request) {
      const {kind, provider, model, usd, adapter} = prepare(request);
      return {kind, provider, model, estimatedUsd: Number.isFinite(usd) ? usd : null, chargeable: usd !== 0, basis: 'the price configured on this installation',
        ...(kind === 'video' ? {license: adapter.license, termsUrl: adapter.terms.url} : {})};
    },

    async search(query, {provider = 'openverse', kind = 'image', limit = 10, consent, signal} = {}) {
      if (typeof query !== 'string' || !query.trim() || query.length > 200) throw bad('say what to search for in at most 200 characters');
      if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw bad('limit must be from 1 to 20');
      const source = stock(provider);
      if (!source.kinds.includes(kind)) throw new EngineError('UNSUPPORTED', `${provider} offers ${source.kinds.join(' and ')} only`);
      const key = createHash('sha256').update(JSON.stringify([provider, kind, limit, query.trim()])).digest('hex').slice(0, 24);
      const cache = read(searchFile, {queries: {}, items: {}});
      const fresh = (at) => Date.parse(now()) - Date.parse(at) < CACHE_MS;
      let refs = cache.queries[key] && fresh(cache.queries[key].at) ? cache.queries[key].refs : null;
      const cached = !!refs;
      if (!refs) {
        allowed(consent, 'the search words');
        const found = await source.search(query.trim(), {kind, limit, signal});
        refs = found.map((i) => i.ref);
        for (const [k, q] of Object.entries(cache.queries)) if (!fresh(q.at)) delete cache.queries[k];
        cache.queries[key] = {at: now(), refs};
        for (const item of found) cache.items[item.ref] = item;
        const live = new Set(Object.values(cache.queries).flatMap((q) => q.refs));
        cache.items = Object.fromEntries(Object.entries(cache.items).filter(([ref]) => live.has(ref)));
        writeJson(searchFile, cache);
      }
      return {provider, cached, results: refs.map((ref) => cache.items[ref]).filter(Boolean).map(({downloadUrl, thumbnailUrl, ...item}) => ({...item, thumbnail: !!thumbnailUrl}))};
    },

    /** A small picture of a search result, fetched here so a browser never contacts the library itself. */
    async thumbnail(ref, {signal} = {}) {
      const item = read(searchFile, {items: {}}).items[ref];
      if (!item?.thumbnailUrl) throw new EngineError('NOT_FOUND', 'this result has no picture; search again');
      const source = stock(item.provider);
      // The person agreed when they searched; the server's own switch still applies.
      requireConsent(env, 'the picture request');
      const {data, type} = await safeFetch(item.thumbnailUrl, {allowHosts: source.hosts, types: Object.keys(TYPES.image), maxBytes: 1024 ** 2, fetch: assetFetch, lookup, signal});
      return {data, type};
    },

    /** Downloads one search result. Only what a search returned can be fetched, with the licence recorded then. */
    async fetchStock(ref, {consent, signal, room} = {}) {
      const item = read(searchFile, {items: {}}).items[ref];
      if (!item) throw new EngineError('NOT_FOUND', 'search again, then pick one of the results');
      const source = stock(item.provider);
      allowed(consent, 'the download request');
      const types = TYPES[item.kind];
      // `room(bytes)` holds storage for the largest answer accepted, or refuses before anything is asked for.
      const into = room?.(MAX_BYTES[item.kind]) ?? staging;
      const {data, type} = await safeFetch(item.downloadUrl, {allowHosts: source.hosts, types: Object.keys(types), maxBytes: MAX_BYTES[item.kind], fetch: assetFetch, lookup, signal});
      const saved = save(into, data, {prefix: `${item.provider}-${item.kind}`, extension: types[type]});
      return {state: 'done', ...saved, kind: item.kind, rights: {...item.rights, hash: saved.sha256}, origin: 'stock'};
    },

    async generate(request, {consent, maxUsd, signal, projectId, room, source, target} = {}) {
      const plan = prepare(request);
      if (request.assetId !== undefined && !source) throw bad('a video from a picture is made inside a project');
      allowed(consent, source ? 'your description and the picture' : 'your description', plan.remote);
      accept(plan, maxUsd);
      if (plan.kind === 'voice') {
        const into = (plan.usd === 0 ? undefined : room?.(VOICE_ROOM)) ?? staging;
        const speaker = createSpeaker({env, chain: plan.chain, billing, fetch, sleep, signal, cacheDir: path.join(dir, 'voice'), ledgerDir, now, scope: {project: projectId}});
        const {take, warnings, error} = await speaker.speak(plan.line);
        if (!take) throw error ?? new EngineError('PROVIDER_FAILED', warnings.at(-1)?.message ?? 'no voice service could read this');
        const copy = save(into, readFileSync(take.file), {prefix: 'ai-voice', extension: '.wav'});
        return {state: 'done', ...copy, provider: plan.provider, model: plan.model, estimatedUsd: take.reused ? 0 : plan.usd, kind: 'voice', rights: take.rights, origin: 'ai-generated', aiGenerated: true, seconds: take.seconds, warnings};
      }
      const {adapter, params, usd} = plan;
      // For a video this only checks that it would fit now; the room is held again when the file is fetched.
      const into = room?.(adapter.maxBytes) ?? staging;
      if (!adapter.async) {
        const made = await spend(account(), {provider: adapter.id, kind: plan.kind, usd, project: projectId}, () => adapter.run(params, signal));
        return {...result(made.data, made.extension, plan.kind, rightsFor(adapter, params.prompt), made.costUsd, into), provider: adapter.id, model: adapter.model, estimatedUsd: usd};
      }
      const held = await hold(account(), {provider: adapter.id, kind: plan.kind, usd, project: projectId});
      let remoteId;
      try { ({remoteId} = await adapter.submit(source ? {...params, image: source.image} : params, signal)); } catch (error) {
        await close(account(), held, {charged: error.billable !== false, outcome: 'unknown', reason: error.message});
        if (held && error.billable !== false) error.spent = {provider: adapter.id, kind: plan.kind, estimatedUsd: usd};
        throw error;
      }
      const job = {id: randomBytes(8).toString('hex'), remoteId, held, kind: plan.kind, provider: adapter.id, state: 'pending', polls: 0,
        createdAt: now(), estimatedUsd: usd, ...(projectId ? {projectId} : {}), ...(target ? {target} : {}), model: adapter.model, rights: rightsFor(adapter, params.prompt, source)};
      saveJob(job);
      return {state: 'pending', jobId: job.id, provider: adapter.id, model: adapter.model, estimatedUsd: usd};
    },

    /**
     * Looks at a pending video once; the caller decides when to ask again. Polls and age are capped.
     * `deliver(result)` runs when the file arrives and its return value is kept on the job.
     */
    async jobStatus(jobId, options = {}) {
      // One look at a job at a time: two at once would settle its charge and import its file twice.
      const release = Object.hasOwn(jobs(), jobId) ? await acquire(dir, `job-${jobId}`, {signal: options.signal}) : () => {};
      try { return await this.lookAtJob(jobId, options); } finally { release(); }
    },

    async lookAtJob(jobId, {consent, signal, deliver, projectId, room} = {}) {
      const job = Object.hasOwn(jobs(), jobId) ? jobs()[jobId] : null;
      // A job started for one project is only visible to that project.
      if (!job || (projectId && job.projectId !== projectId)) throw new EngineError('NOT_FOUND', 'no such generation job');
      if (job.state !== 'pending') return publicJob(job);
      const settle = async (charge) => {
        if (job.held) { const {held} = job; job.held = null; saveJob(job); await close(account(), held, charge); }
      };
      // The service that took the job is the one asked about it, whatever is configured now.
      const adapter = generatorFromEnv(job.kind, env, deps, job.provider);
      if (job.polls >= (adapter?.maxPolls ?? MAX_POLLS) || Date.parse(now()) - Date.parse(job.createdAt) > (adapter?.maxJobMs ?? MAX_JOB_MS)) {
        await settle({outcome: 'unknown'});
        saveJob({...job, state: 'abandoned', message: 'the service did not finish in time; check with the provider before trying again'});
        return publicJob(jobs()[jobId]);
      }
      if (!adapter) throw new EngineError('UNAVAILABLE', `the ${job.kind} provider "${job.provider}" is no longer configured`);
      allowed(consent, 'the job request', adapter.remote);
      job.polls++;
      saveJob(job);
      const seen = await adapter.status(job.remoteId, signal);
      if (seen.state === 'pending' || seen.state === 'in_progress') return publicJob(job);
      await settle({costUsd: seen.costUsd, outcome: seen.state === 'completed' ? 'done' : 'failed'});
      if (seen.state !== 'completed') {
        saveJob({...job, state: 'failed', message: seen.message ?? `the service reported ${seen.state}`});
        return publicJob(jobs()[jobId]);
      }
      if (!seen.contentUrl) throw new EngineError('PROVIDER_FAILED', 'the finished video has no usable address');
      // Refused here the job stays pending, so the paid file can still be fetched once there is room.
      const into = room?.(adapter.maxBytes) ?? staging;
      const made = await adapter.download(seen.contentUrl, signal);
      const done = result(made.data, made.extension, job.kind, job.rights, seen.costUsd, into);
      const delivered = deliver ? await deliver(done) : {file: done.file};
      saveJob({...job, state: 'done', ...delivered});
      return publicJob(jobs()[jobId]);
    },

    /** Generation jobs of one project (or all, without one), newest first. Nothing is asked of any service. */
    listJobs({projectId} = {}) {
      return Object.values(jobs()).filter((j) => !projectId || j.projectId === projectId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(publicJob);
    },

    /** Stops a pending job. The estimate stays charged: what the service bills for a stopped job is not known. */
    async cancelJob(jobId, {consent, signal, projectId} = {}) {
      const release = Object.hasOwn(jobs(), jobId) ? await acquire(dir, `job-${jobId}`, {signal}) : () => {};
      try {
        const job = Object.hasOwn(jobs(), jobId) ? jobs()[jobId] : null;
        if (!job || (projectId && job.projectId !== projectId)) throw new EngineError('NOT_FOUND', 'no such generation job');
        if (job.state !== 'pending') return publicJob(job);
        const adapter = generatorFromEnv(job.kind, env, deps, job.provider);
        if (!adapter?.cancel) throw new EngineError('UNSUPPORTED', `${job.provider} offers no way to stop a job here; it may finish and be charged`);
        allowed(consent, 'the cancel request', adapter.remote);
        const {cancelled} = await adapter.cancel(job.remoteId, signal);
        if (!cancelled) throw new EngineError('PROVIDER_FAILED', 'the job was not stopped; it may have finished, so look at it with a status request');
        const {held} = job;
        saveJob({...job, held: null, state: 'cancelled'});
        if (held) await close(account(), held, {outcome: 'unknown'});
        return publicJob(jobs()[jobId]);
      } finally { release(); }
    },
  };
};

/** Imports a fetched or generated file as a project asset, keeping its provenance, and removes the staged copy. */
export const importResult = async (engine, projectId, made) => {
  // A staging folder inside this engine's own folder (a hosted customer's) is charged to their quota and they cannot
  // empty it, so the copy goes even when the import fails. Elsewhere the person keeps the file they paid for.
  const charged = !!engine.projectDir && isInside(path.dirname(engine.projectDir(projectId)), made.file);
  let imported;
  try {
    imported = await engine.importAsset(projectId, made.file, {rights: made.rights, origin: made.origin, temporary: true});
  } catch (error) {
    if (charged) rmSync(made.file, {force: true});
    throw error;
  }
  const {asset, project, reused} = imported;
  rmSync(made.file, {force: true});
  const {file, ...shown} = asset;
  return {asset: shown, revision: project.revision, reused};
};

/** The service's actions on one project: what comes back is imported as an asset with its provenance. */
export const projectMedia = (service, engine, projectId) => {
  engine.getProject(projectId);
  // The project's own count of outside calls, shown in its render manifests.
  const count = (call) => { if (engine.projectDir) recordUsage(engine.projectDir(projectId), call); };
  /** The picture a video is made from, read from the project. Its licence must allow changing it. */
  const still = (assetId) => {
    const asset = engine.getProject(projectId).doc.assets.find((a) => a.id === assetId);
    if (!asset) throw new EngineError('NOT_FOUND', 'no such asset');
    if (asset.kind !== 'image') throw bad('choose a picture to make the video from');
    if (/-ND(-|$)/i.test(asset.rights?.license ?? '')) throw new EngineError('RIGHTS_REFUSED', 'the licence of this picture does not allow changing it');
    const file = sourcePath(engine.projectDir(projectId), asset);
    const extension = path.extname(file).toLowerCase().replace('.jpeg', '.jpg');
    if (!['.png', '.jpg', '.webp'].includes(extension) || statSync(file).size > 20 * 1024 ** 2) throw new EngineError('UNSUPPORTED', 'use a PNG, JPEG or WebP picture up to 20 MB');
    return {assetId, sha256: asset.sha256, rights: asset.rights, image: {data: readFileSync(file), extension}};
  };
  const spoken = (assetId) => {
    const asset = engine.getProject(projectId).doc.assets.find((a) => a.id === assetId);
    if (!asset) throw new EngineError('NOT_FOUND', 'no such asset');
    if (!['audio', 'video'].includes(asset.kind) || asset.hasAudio === false) throw bad(`asset "${assetId}" has no sound`);
    return asset;
  };
  // A failed call that may still be charged is counted like a successful one.
  const counted = async (work) => {
    try { return await work(); } catch (error) {
      if (error.spent) count(error.spent);
      throw error;
    }
  };
  // A fetch into the customer's own folder that could not be imported would be paid for and then deleted, so room for
  // the largest possible answer is held before asking. Elsewhere the person keeps the file and nothing is held.
  const charged = () => !!(engine.holdRoom && engine.projectDir && service.dir && isInside(path.dirname(engine.projectDir(projectId)), service.dir));
  const holding = async (work) => {
    let held, folder;
    const room = (bytes) => {
      if (!charged()) return undefined;
      folder = path.join(service.dir, 'staging', `${TAG}-${randomBytes(4).toString('hex')}`);
      held = engine.holdRoom(projectId, {bytes, folder});
      return folder;
    };
    try {
      // `settle` once the file is here: what it did not need is given back, so the import is not counted against it.
      return await work(room, () => held?.settle());
    } finally {
      held?.release();
      if (folder) { try { rmdirSync(folder); } catch { /* never made, or still holds a file */ } }
    }
  };
  const imported = async (made, settle) => {
    const {file, ...about} = made;
    settle?.();
    return {...about, ...(await importResult(engine, projectId, made))};
  };
  return {
    transcriptionEstimate: (assetId) => service.transcriptionEstimate(spoken(assetId).duration),
    /** The transcript is saved as an ordinary edit, so it is kept once it has been paid for. */
    async transcribe(assetId, options = {}) {
      const asset = spoken(assetId);
      const made = await counted(() => service.transcribe(sourcePath(engine.projectDir(projectId), asset), {...options, seconds: asset.duration, projectId}));
      count({kind: 'transcription', ...made});
      const {revision} = engine.applyEdit(projectId, [{op: 'setTranscript', assetId, segments: made.segments, source: `service:${made.provider}`}], {author: 'speech recognition', summary: 'Added a transcript'});
      return {...made, revision};
    },
    async add(ref, options) {
      engine.checkRoom?.(projectId);
      return holding(async (room, settle) => imported(await service.fetchStock(ref, {...options, room}), settle));
    },
    /** Narration is estimated from the project's own lines; everything else from the request. */
    async estimate(request) {
      if (request?.kind !== 'narration') {
        if (request?.assetId !== undefined) still(request.assetId);
        const {target, ...rest} = request ?? {};
        return service.estimate(rest);
      }
      return {kind: 'narration', ...narrationEstimate(engine.getProject(projectId).doc, {speaker: service.speaker()}), basis: 'the prices configured on this installation'};
    },
    async generate({target, ...request}, options = {}) {
      engine.checkRoom?.(projectId); // before anything is charged
      if (target !== undefined) {
        const scene = engine.getProject(projectId).doc.timeline.scenes.find((s) => s.id === target.sceneId);
        if (request.kind !== 'video' || !scene || (target.layerId !== undefined && !scene.layers?.some((l) => l.id === target.layerId))) throw bad('target names a scene (and layer) of this project, for a video');
      }
      const source = request.assetId === undefined ? undefined : still(request.assetId);
      return holding(async (room, settle) => {
        const made = await counted(() => service.generate(request, {...options, projectId, room, source, target}));
        count({...made, kind: request.kind});
        const done = made.state === 'done' ? await imported(made, settle) : made;
        if (charged()) service.trim?.();
        return done;
      });
    },
    jobs: () => service.listJobs({projectId}),
    cancel: (jobId, options = {}) => service.cancelJob(jobId, {...options, projectId}),
    /** A finished clip that was made for a place on the timeline comes back with the operations that put it there. */
    async job(jobId, options = {}) {
      const found = await holding((room, settle) => service.jobStatus(jobId, {...options, projectId, room,
        deliver: async (made) => { settle(); count({jobId, kind: made.kind, costUsd: made.costUsd}); const {asset, revision} = await importResult(engine, projectId, made); return {assetId: asset.id, revision, costUsd: made.costUsd}; }}));
      if (found.state !== 'done' || !found.target || !found.assetId) return found;
      const {revision, doc} = engine.getProject(projectId);
      const {sceneId, layerId} = found.target;
      const layers = doc.timeline.scenes.find((s) => s.id === sceneId)?.layers ?? [];
      if (layers.some((l) => l.assetId === found.assetId)) return found; // already placed
      // The timeline may have moved on while the clip was made; the clip is kept either way.
      if (!doc.timeline.scenes.some((s) => s.id === sceneId) || (layerId !== undefined && !layers.some((l) => l.id === layerId && l.type === 'image'))) {
        return {...found, placement: {baseRevision: revision, ops: [], warnings: ['the place it was made for has changed; add the clip yourself']}};
      }
      const {placeMotion} = await import('../motion-plan.mjs');
      return {...found, placement: {baseRevision: revision, ...placeMotion(doc, {sceneId, layerId, assetId: found.assetId})}};
    },
  };
};
