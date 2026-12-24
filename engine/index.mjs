// The one programmatic API. CLI, MCP server and REST API call this and hold no engine logic of their own.
import {constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync} from 'node:fs';
import path from 'node:path';
import {screeningFromEnv} from './assets/screen.mjs';
import {assertContinuity, checkContinuity} from './continuity.mjs';
import {assertMotion, MOTION_INTENTS} from './motion-plan.mjs';
import {assertStoryboardApproved} from './editorial-approval.mjs';
import {cancelJob, createJob, listJobs, readJob, resumeJob, startWorker} from './jobs.mjs';
import {hashFile, openStore, writeJson} from './store.mjs';
import {sourceTimeMap} from './timing.mjs';
import {sourcePath} from './render/preflight.mjs';
import {sourceSeconds} from './ramp.mjs';
import {detectorStatus} from './subjects/models.mjs';
import {fontStatus} from './fonts/index.mjs';
import {canvasSize, outputSettings} from './output.mjs';
import {checkDisk, folderBytes, limitsFromEnv, REMOTE_LIMITS} from './limits.mjs';
import {tempPrefix} from './owner.mjs';
import {reserve} from './quota.mjs';
import {autoRecovery, recover} from './recovery.mjs';
import {CLIENT_OPERATIONS} from './ops.mjs';
import {ANIMATIONS, DELIVERIES, EngineError, FORMATS, GENRES, LAYER_TYPES, NARRATION_MODES, SCHEMA_VERSION, SHOT_ROLES, STYLES, TRANSITIONS} from './schema.mjs';
import {editingCapabilities} from './editing.mjs';
import {BUNDLED_FILTERS, PROCESSING_STEPS} from './audio/filters.mjs';
import {alignTake, findBeats, speechCapabilities, storedBeats, transcribeAsset} from './audio/analyse.mjs';
import {voiceLanguages} from './audio/language.mjs';
import {CAPABILITY_GROUPS, CONTRACT_VERSION, migrateDocument} from './contracts.mjs';
import {ws} from '../scripts/lib/workspace.mjs';

export {EngineError} from './schema.mjs';
export * from './contracts.mjs';

/**
 * `dir` holds the projects (default <workspace>/projects). A hosted service passes one folder per tenant,
 * so an id from a request can never reach another tenant's data. `deps` replaces heavy parts in tests;
 * `deps.scan(file, {projectId, name, kind, origin})` -> {allowed, reason?} screens every imported file (see store.mjs).
 */
/** A person's consent to outside voice services for one render, with the most they accepted to pay. */
const consented = (media) => (media?.consent === true && media.maxUsd >= 0 && Number.isFinite(media.maxUsd) ? {consent: true, maxUsd: media.maxUsd, ...(media.billed === true ? {billed: true} : {})} : undefined);

/** Slides given as data go through the same outline reader as typed ones, so they meet the same limits. */
const outlineOf = (slides) => {
  if (!Array.isArray(slides)) throw new EngineError('BAD_REQUEST', 'slides must be a list');
  const line = (v) => String(v ?? '').replace(/\s+/g, ' ').replace(/^-{3,}|^#+/, '').trim();
  return slides.map((s) => [`# ${line(s?.title)}`, ...(Array.isArray(s?.points) ? s.points : []).map((p) => `- ${line(p)}`), ...(s?.notes ? [`Notes: ${line(s.notes)}`] : [])].join('\n')).join('\n');
};

/**
 * `localVoiceOnly` marks every render so that no outside voice service reads its narration, for callers who must not
 * spend the operator's money. `catalogDir` is the asset catalogue; only the default single-user engine gets the workspace's, so tenants never share it.
 */
export const createEngine = ({dir, catalogDir = dir === undefined ? ws('assets') : undefined, localVoiceOnly = false, limits: given, remote = false, deps = {}} = {}) => {
  dir ??= ws('projects');
  const store = openStore(dir);
  const projectDir = (id) => store.projectDir(id);
  const inspect = deps.inspect ?? (async (file) => (await import('./media/probe.mjs')).probe(file));
  // One-way: once an engine serves remote clients, every import it makes needs a scanner, and storage is bounded
  // unless whoever made the engine gave its limits (an empty object is a decision to have none).
  let strict = false, limits = given ?? limitsFromEnv();
  const serveRemote = () => {
    strict = true;
    limits = given ?? limitsFromEnv(process.env, REMOTE_LIMITS);
  };
  if (remote) serveRemote();
  const take = async (id, file, {derived = false, ...options} = {}) => {
    const result = await addFile(id, file, {...options, inspect, scan: deps.scan, requireScanner: strict || options.requireScanner === true});
    if (!derived) await remember(id, result);
    return result;
  };

  /** Planners propose against the head; applying uses the `baseRevision` returned here. */
  const onHead = (id, plan) => { const project = store.get(id); return Promise.resolve(plan(project.doc, project)).then((result) => ({baseRevision: project.revision, ...result})); };
  const assetOf = (doc, assetId) => doc.assets.find((a) => a.id === assetId) ?? (() => { throw new EngineError('NOT_FOUND', 'no such asset'); })();

  /** An engine that serves remote clients never spends the operator's money or network on their behalf. */
  const localOnly = (what) => { if (strict || localVoiceOnly) throw new EngineError('NOT_ENTITLED', `${what} is not offered on this service`); };
  // Which video model the operator set up is not told to remote callers, who cannot use it.
  const motionEnv = () => (strict || localVoiceOnly ? {} : deps.env ?? process.env);
  // Converting with LibreOffice runs a program on the operator's machine, so only local callers may cause it.
  const slideReading = () => ({env: deps.env, office: !(strict || localVoiceOnly), officeRun: deps.officeRun, pdfjsRun: deps.pdfjsRun});

  const connected = async (id, request) => {
    localOnly('looking at samples with a model');
    const {connectReview} = await import('./review-service.mjs');
    return connectReview({...request, projectDir: projectDir(id), env: deps.env ?? process.env, provider: deps.reviewProvider, run: deps.ffmpeg});
  };

  const clientOps = (ops) => {
    const refused = (Array.isArray(ops) ? ops : []).find((o) => !CLIENT_OPERATIONS.includes(o?.op));
    if (refused) throw new EngineError('OP_UNKNOWN', `unknown or reserved operation "${refused?.op}"`);
    return ops;
  };

  /** Who can speak each language. A caller who may only use local voices is not told about outside services. */
  const languages = () => {
    try {
      const table = voiceLanguages({env: deps.env ?? process.env});
      if (localVoiceOnly) for (const row of Object.values(table)) { row.providers = row.providers.filter((p) => p.local); delete row.unstated; }
      return table;
    } catch (error) {
      return {error: error.message};
    }
  };

  /** Quota room in a project (none yet for a new one) and in this engine's folder, held until released. */
  const hold = (id, {bytes = 0, paths, temporary} = {}) => reserve({limits, tenantDir: dir, projectDir: id === undefined ? undefined : projectDir(id), bytes, paths, temporary,
    // Before refusing, what killed processes left behind is cleared.
    recover: autoRecovery() ? () => recover(dir) : undefined});
  /** As `hold`, and the disk must have the bytes too. Answers the function that lets the room go. */
  const admit = (id, {bytes = 0, ...options} = {}) => {
    const held = hold(id, {bytes, ...options});
    try {
      if (bytes) checkDisk(id === undefined ? dir : projectDir(id), {need: bytes, free: deps.freeBytes});
    } catch (error) {
      held.release();
      throw error;
    }
    return held.release;
  };
  /**
   * Room is asked only for bytes that will really be added: nothing for a file the project already has. A `temporary`
   * source (a derived or generated file waiting inside these folders) is removed afterwards, so it is not counted twice.
   */
  const addFile = async (id, file, {temporary, ...options}) =>
    store.importAsset(id, file, {...options, admit: (bytes, paths) => admit(id, {bytes, paths, temporary: temporary ? file : undefined})});

  const held = () => {
    if (!catalogDir) throw new EngineError('NOT_AVAILABLE', 'this engine has no asset catalogue');
    return import('./assets/catalog.mjs').then((m) => m.openCatalog(catalogDir));
  };
  /**
   * Every import is remembered in the catalogue with a copy of the file, so it can be found and used again. The same
   * bytes are kept once. A catalogue that cannot be written does not undo the import.
   */
  const remember = async (id, {asset, reused}) => {
    if (!catalogDir || asset.kind === 'document') return;
    try {
      // A repeated import only carries its terms to an item still held; it does not bring back a deleted one.
      if (reused && !(await held()).all().some((x) => x.sha256 === asset.sha256)) return;
      const file = `files/${asset.sha256.slice(0, 32)}${path.extname(asset.file)}`;
      const target = path.join(catalogDir, file);
      if (!existsSync(target)) {
        mkdirSync(path.dirname(target), {recursive: true});
        copyFileSync(path.join(projectDir(id), asset.file), target, constants.COPYFILE_FICLONE);
      }
      const {expiresAt} = asset.rights;
      (await held()).add({kind: asset.kind, title: asset.rights.title ?? asset.name, file, sha256: asset.sha256, rights: asset.rights,
        ...(Date.parse(expiresAt) > 0 ? {expiresAt} : {})});
    } catch (error) {
      console.error(`the asset catalogue was not updated: ${error.message}`);
    }
  };
  const confirmationsFile = (id) => path.join(projectDir(id), 'rights-confirmations.json');
  const confirmationsOf = (id) => (existsSync(confirmationsFile(id)) ? JSON.parse(readFileSync(confirmationsFile(id), 'utf8')) : []);
  const consentsFile = (id) => path.join(projectDir(id), 'voice-consents.json');
  const consentsOf = (id) => (existsSync(consentsFile(id)) ? JSON.parse(readFileSync(consentsFile(id), 'utf8')) : []);
  /** What a confirmation is about: an asset, a rig ("rig:<id>") or a narration voice ("voice:<provider>:<voice>"). */
  const judged = async (doc, assetId) => {
    if (String(assetId).startsWith('voice:')) return {};
    if (!String(assetId).startsWith('rig:')) return assetOf(doc, assetId);
    const rig = (doc.characters ?? []).find((r) => `rig:${r.id}` === assetId);
    if (!rig) throw new EngineError('NOT_FOUND', 'no such rig');
    return {sha256: (await import('./assets/gate.mjs')).rigHash(rig)};
  };
  /** Word times per line: a list of {text, start, end}, or the text of an SRT, VTT or JSON timing file. */
  const wordsOf = async (value) => (await import('./audio/word-timings.mjs')).parseTimings(typeof value === 'string' ? value : JSON.stringify(value));
  /** An aligner's {words, phones} keeps its phone times; anything else is read as word times. */
  const timingOf = async (value) => {
    if (!value || Array.isArray(value) || typeof value !== 'object' || value.phones === undefined) return wordsOf(value);
    const ordered = (p, i, all) => typeof p?.text === 'string' && Number.isFinite(p.start) && Number.isFinite(p.end) && p.end >= p.start && p.start >= (all[i - 1]?.start ?? 0);
    if (!Array.isArray(value.phones) || !value.phones.every(ordered)) throw new EngineError('BAD_REQUEST', 'phones need ordered text, start and end');
    return {phones: value.phones, words: value.words === undefined ? [] : await wordsOf(value.words)};
  };
  /** Aligns each recorded on-screen line that has no supplied timing, with the person's own local aligner. */
  const alignRecordings = async (id, doc, supplied) => {
    if (localVoiceOnly) throw new EngineError('NOT_AVAILABLE', 'local alignment is not offered to remote callers; supply the timings');
    const aligner = deps.aligner ?? (await import('./audio/recognisers.mjs')).localSpeechFromEnv().aligner;
    if (!aligner?.available()) throw new EngineError('UNSUPPORTED', 'no forced aligner is configured (DRISHYAFORGE_MFA_BIN and DRISHYAFORGE_MFA_MODELS); supply the timings');
    const {sourcePath} = await import('./render/preflight.mjs');
    const made = {};
    for (const scene of doc.timeline.scenes) for (const line of scene.narration ?? []) {
      if (Object.hasOwn(supplied, line.id) || !line.assetId || !(line.speakerId ?? scene.speakerId)) continue;
      if (line.in !== undefined || line.out !== undefined) {
        // A divided line was cut on the transcript of its recording, which still times both halves.
        const words = (await import('./narration-edit.mjs')).playedWords(doc.transcripts?.[line.assetId], line);
        if (words.length) made[line.id] = words;
        continue;
      }
      made[line.id] = await aligner.align(sourcePath(projectDir(id), assetOf(doc, line.assetId)), line.text, {language: line.language ?? doc.brief.language ?? 'en', seconds: line.seconds});
    }
    return made;
  };

  const look = async (id, asset, options) => {
    if (localVoiceOnly) throw new EngineError('NOT_AVAILABLE', 'local subject detection is not offered to remote callers; supply the boxes');
    const {detectSubjects} = await import('./subjects/index.mjs');
    return detectSubjects({projectDir: projectDir(id), asset, ...options, run: deps.ffmpeg, detector: deps.subjectDetector, env: deps.env ?? process.env});
  };

  return {
    capabilities: () => ({
      schemaVersion: SCHEMA_VERSION, formats: FORMATS, genres: GENRES, styles: STYLES, layerTypes: LAYER_TYPES, shotRoles: SHOT_ROLES,
      transitions: TRANSITIONS, animations: ANIMATIONS, narrationModes: NARRATION_MODES, deliveries: DELIVERIES, operations: CLIENT_OPERATIONS, ...editingCapabilities(),
      contractVersion: CONTRACT_VERSION, capabilityGroups: CAPABILITY_GROUPS,
      motionIntents: Object.keys(MOTION_INTENTS),
      voiceLanguages: languages(), speech: speechCapabilities(deps.env ?? process.env),
      // Steps the bundled FFmpeg lacks need the person's own; final renders refuse rather than leave them out.
      audioProcessing: {steps: PROCESSING_STEPS, needsFullFfmpeg: Object.keys(PROCESSING_STEPS).filter((k) => !BUNDLED_FILTERS.includes(PROCESSING_STEPS[k])), fullFfmpegSet: !!(deps.env ?? process.env).DRISHYAFORGE_FFMPEG},
      subjectDetection: {ready: detectorStatus(deps.env ?? process.env).ready},
      bundledFonts: fontStatus(deps.env ?? process.env).installed,
    }),
    createProject: (input) => store.create(migrateDocument(input)),
    listProjects: (options) => store.list(options),
    getProject: (id, revision) => {
      const project = store.get(id, revision);
      return {...project, doc: migrateDocument(project.doc)};
    },
    renameProject: (id, name) => store.rename(id, name),
    duplicateProject: (id, name) => {
      const release = admit(undefined, {bytes: folderBytes(path.join(projectDir(id), 'sources'))});
      try { return store.duplicate(id, name); } finally { release(); }
    },
    archiveProject: (id, archived) => store.archive(id, archived),
    listRevisions: (id) => store.revisions(id),
    restoreRevision: (id, revision, options) => store.restore(id, revision, options),
    proposeEdit: (id, ops) => store.propose(id, clientOps(ops)),
    /** `baseRevision` guards against editing over someone else's change. */
    applyEdit: (id, ops, {baseRevision, author, summary} = {}) => {
      const head = store.get(id).revision;
      if (baseRevision !== undefined && baseRevision !== head) throw new EngineError('REVISION_CONFLICT', `the project is at revision ${head}; read it again before changing it`);
      // The base goes down to the write, so another process cannot slip a change in between.
      return store.apply(id, clientOps(ops), {author, summary, ...(baseRevision === undefined ? {} : {baseRevision})});
    },
    /** Throws when the quota is already full, for a caller about to pay for something it would then have to store. */
    checkRoom: (id) => admit(id)(),
    /**
     * Holds `bytes` of this project's quota for what a caller is about to receive (into `folder`, when it lies in this
     * engine's folder), or throws. Answers {settle, release}: settle once it has arrived; always release.
     */
    holdRoom(id, {bytes = 0, folder} = {}) {
      store.get(id);
      const held = hold(id, {bytes, paths: folder ? [folder] : []});
      try { if (bytes) checkDisk(projectDir(id), {need: bytes, free: deps.freeBytes}); } catch (error) {
        held.release();
        throw error;
      }
      return held;
    },
    importAsset: (id, file, {rights, origin, maxBytes, temporary} = {}) => take(id, file, {rights, origin, maxBytes, temporary}),
    requireScanning: serveRemote,
    /** Removes what killed renders and derivations left behind (recovery.mjs). `cache` also drops what can be remade. */
    recover: (id, {cache, elsewhere} = {}) => {
      if (id !== undefined) store.get(id);
      return recover(dir, {projectId: id, cache, elsewhere});
    },
    // Quarantine: surfaces for agents must not offer these, and hosted ones only to a named administrator.
    listQuarantine: async (id) => (await import('./assets/quarantine.mjs')).listQuarantine(projectDir(id)),
    inspectQuarantine: async (id, entry) => (await import('./assets/quarantine.mjs')).inspectQuarantine(projectDir(id), entry),
    /** A person's deletion, like the catalogue's: one `entry`, or all. */
    purgeQuarantine: async (id, {entry, by} = {}) => ({removed: (await import('./assets/quarantine.mjs')).purgeQuarantine(projectDir(id), {entry, by})}),
    /**
     * A person's request to try a refused file again. It goes through the whole import once more, and a scanner must
     * be there to clear it; anything short of that leaves it where it was. Never on an engine serving remote clients.
     */
    async releaseQuarantine(id, entry, {rights, by = 'local', confirm} = {}) {
      localOnly('releasing quarantined files');
      if (confirm !== true) throw new EngineError('BAD_REQUEST', 'a person must confirm');
      if (!deps.scan && !screeningFromEnv(deps.env ?? process.env, {remote: true}).report.available) {
        throw new EngineError('NOT_AVAILABLE', 'releasing needs a malware scanner to check the file again, and none was found');
      }
      const quarantine = await import('./assets/quarantine.mjs');
      const {name, origin, extension = path.extname(name).toLowerCase()} = await quarantine.inspectQuarantine(projectDir(id), entry);
      const file = quarantine.heldFile(projectDir(id), entry);
      if (!file) throw new EngineError('ASSET_MISSING', 'no file is held for this entry; import the original again');
      if (!/^\.[a-z0-9]{1,5}$/.test(extension)) throw new EngineError('BAD_SOURCE', 'the file type of this entry is not known; import the original again');
      const folder = mkdtempSync(tempPrefix('release'));
      try {
        const copy = path.join(folder, `released${extension}`);
        copyFileSync(file, copy);
        const {asset, reused} = await take(id, copy, {rights, origin, name, requireScanner: true, keepRefused: false});
        quarantine.releasedQuarantine(projectDir(id), entry, by);
        return {asset, reused, revision: store.get(id).revision};
      } finally {
        rmSync(folder, {recursive: true, force: true});
      }
    },
    setAssetRights(id, assetId, rights, options) {
      const project = store.setAssetRights(id, assetId, rights, options);
      const asset = project.doc.assets.find((a) => a.id === assetId);
      if (catalogDir && asset?.sha256) import('./assets/catalog.mjs').then((m) => m.openCatalog(catalogDir).setRights(asset.sha256, asset.rights)).catch((error) => console.error(error.message));
      return project;
    },
    /** Imports a catalogued file into a project with the rights recorded for it. `key` is its hash or provider item id. */
    async addFromCatalog(id, key) {
      const {item, file} = (await held()).fileOf(key);
      if (!file) throw new EngineError('ASSET_MISSING', 'the catalogue holds no file for this item; import it again');
      return take(id, file, {rights: item.rights, origin: 'catalog', name: `${String(item.title).replace(/\.[a-z0-9]{1,5}$/i, '')}${path.extname(file)}`});
    },
    /** New working media from an asset (see media/derive.mjs). Runs FFmpeg, one job at a time. */
    async deriveAsset(id, assetId, {type, options} = {}, {signal, maxBytes} = {}) {
      const asset = store.get(id).doc.assets.find((a) => a.id === assetId);
      if (!asset) throw new EngineError('NOT_FOUND', 'no such asset');
      const {derive} = await import('./media/derive.mjs');
      return derive({projectDir: projectDir(id), asset, type, options, signal, maxBytes, run: deps.ffmpeg, filters: deps.filters, fullTool: deps.fullFfmpeg, env: deps.env,
        reserve: (folder) => hold(id, {paths: [folder]}),
        importFile: (file, info) => take(id, file, {...info, maxBytes, derived: true, temporary: true})});
    },
    /** By default the approval covers, for the final render, the shapes of the previews that were finished. */
    approve(id, input) {
      const {hash} = store.get(id, input.revision);
      const watched = listJobs(projectDir(id)).filter((j) => j.state === 'done' && j.quality === 'preview' && j.hash === hash).flatMap((j) => j.formats);
      return store.approve(id, {...input, formats: input.formats ?? (watched.length ? watched : undefined)});
    },
    isApproved: (id, kind, revision) => store.isApproved(id, kind, revision),
    projectDir,

    // Editorial planning and intake. Each proposes; nothing is saved until the operations are applied.
    planStoryboard: (id, input = {}) => onHead(id, async (doc) => (await import('./editorial-storyboard.mjs')).planStoryboard(doc, input)),
    async getStoryboard(id) {
      const {revision, doc} = store.get(id);
      const {cueList} = await import('./editorial-storyboard.mjs');
      const {storyboardState} = await import('./editorial-approval.mjs');
      return {revision, storyboard: doc.storyboard ?? [], cues: cueList(doc, doc.storyboard ?? []), approval: storyboardState(projectDir(id), doc)};
    },
    /** A person's act, like approve(): surfaces for agents must not offer it. */
    async approveStoryboard(id, input) {
      const {approveStoryboard} = await import('./editorial-approval.mjs');
      return approveStoryboard(projectDir(id), store.get(id).doc, input);
    },
    /** The continuity bible and characters across scenes, checked against the current revision. */
    continuityCheck(id) {
      const {revision, doc} = store.get(id);
      return {revision, ...checkContinuity(doc)};
    },
    /**
     * A new project from a legacy episode folder (see legacy.mjs), built with ordinary operations. The episode is only
     * read. The folder is on this computer, so only the person's own command line offers this.
     */
    async importEpisode(folder, {name, look} = {}) {
      const episode = (await import('./legacy.mjs')).readEpisode(folder, {sounds: deps.publicDir, look});
      const {id} = store.create(migrateDocument({name: name ?? episode.name, brief: episode.brief}));
      const assetIds = {}, failed = [];
      for (const {key, file, kind, rights} of episode.media) {
        try {
          assetIds[key] = (await take(id, file, {origin: 'legacy episode', rights})).asset.id;
        } catch (error) { failed.push(`${kind === 'audio' ? 'sound' : 'picture'} "${path.basename(file)}" was not imported: ${error.message}`); }
      }
      const {revision} = store.apply(id, episode.build(assetIds), {summary: 'Imported a legacy episode'});
      return {projectId: id, revision, unmapped: [...episode.unmapped(), ...failed], sources: episode.sources};
    },
    /** With no sources, claims or script, checks the project's own words against its recorded research. */
    checkResearch: (id, {sources, claims, script, fetch, consent} = {}) => onHead(id, async (doc) => {
      // With `fetch`, sources named by address and given no text are read first (source-fetch.mjs).
      if (fetch === true) {
        localOnly('fetching sources');
        sources = await (await import('./source-fetch.mjs')).fetchSources(sources, {consent, env: deps.env ?? process.env, fetch: deps.assetFetch, lookup: deps.lookup});
      }
      const research = await import('./editorial-research.mjs');
      return sources === undefined && claims === undefined && script === undefined ? research.checkDocumentClaims(doc) : research.checkResearch({sources, claims, script});
    }),
    /** Searches free sources for the claims (by default the project's own words). Offers quotes; decides nothing. */
    async discoverResearch(id, {claims, script, queries, language, ...options} = {}) {
      localOnly('searching for sources');
      const {doc} = store.get(id);
      const {discoverSources} = await import('./research/discovery.mjs');
      const own = claims === undefined && script === undefined
        ? doc.timeline.scenes.flatMap((s) => [...(s.narration ?? []).map((n) => n.text), ...(s.layers ?? []).map((l) => l.text).filter(Boolean)]).join('\n') : script;
      return discoverSources({...options, claims, script: own, queries, language: language ?? doc.brief.language ?? 'en'},
        {env: deps.env ?? process.env, fetch: deps.assetFetch, lookup: deps.lookup, request: deps.searchFetch});
    },
    /** Held material only. The shared catalogue is read only when this engine was given one. */
    planBroll: (id, {intent, perMoment} = {}) => onHead(id, async (doc) => {
      const catalog = catalogDir ? (await import('./assets/catalog.mjs')).openCatalog(catalogDir).all() : [];
      return (await import('./editorial-broll.mjs')).planBroll(doc, {catalog, intent, perMoment});
    }),
    /** A follow-up such as "shorten the part where I say ...". May use a model the person configured (`options.provider`). */
    proposeRevision: async (id, input = {}) => (await import('./editorial-revision.mjs')).proposeRevision({onUsage: (await import('./usage.mjs')).planningUsage(projectDir(id)), ...input, project: store.get(id)}),
    planVariant: (id, input = {}) => onHead(id, async (doc) => (await import('./editorial-variants.mjs')).planVariant(doc, input, {env: motionEnv()})),
    /** Asks for real subject motion from a still or from words; generation itself is the media service's. */
    planMotion: (id, input = {}) => onHead(id, async (doc) => (await import('./motion-plan.mjs')).planMotion(doc, input, {env: motionEnv()})),
    /**
     * Local checks only, unless `analyse` asks a configured model to look (consent, accepted price and budget as for
     * any paid service; never on an engine that serves remote clients) or the embedding code passes its own
     * `sample` and `analyser` with the person's `consent`.
     */
    reviewRender: async (id, {jobId, analyse, consent, maxUsd, ...options} = {}) => {
      const {reviewRender} = await import('./editorial-review.mjs');
      const project = store.get(id);
      let job = jobId ? readJob(projectDir(id), jobId) : undefined;
      if (analyse !== true) return reviewRender({...options, consent, project, job});
      localOnly('looking at samples with a model');
      job ??= listJobs(projectDir(id)).find((j) => j.state === 'done' && j.revision === project.revision);
      if (job && job.revision !== project.revision) throw new EngineError('REVISION_CONFLICT', 'that render is of an older revision; render again before reviewing');
      const video = job?.state === 'done' && job.artifacts.find((a) => a.kind === 'video');
      if (!video) throw new EngineError('NOT_READY', 'render this revision first; there is no finished video to look at');
      const outside = await connected(id, {consent, maxUsd, audio: options.audio});
      const manifest = path.join(projectDir(id), 'exports', job.id, 'manifest.json');
      return reviewRender({...options, project, job, consent: outside.consent, analyser: outside.analyser, signal: outside.signal,
        sample: outside.sampler(path.join(projectDir(id), 'exports', job.id, video.name)),
        timings: existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')).sceneTimes : undefined});
    },
    async analyseFootage(id, assetId, {analyse, consent, maxUsd, ...options} = {}) {
      const project = store.get(id);
      const asset = assetOf(project.doc, assetId);
      const {analyseFootage} = await import('./editorial-review.mjs');
      if (analyse !== true) return analyseFootage({...options, consent, project, assetId});
      if (asset.kind !== 'video' && asset.kind !== 'image') throw new EngineError('BAD_REQUEST', 'only a picture or clip can be looked at');
      const outside = await connected(id, {consent, maxUsd});
      return analyseFootage({project, assetId, consent: outside.consent, analyser: outside.analyser, signal: outside.signal,
        sample: outside.sampler(sourcePath(projectDir(id), asset))});
    },
    /** `file` is read from this computer, so a caller offering it to others must confine it first. */
    planSlides: (id, {file, outline, slides, images} = {}) => onHead(id, async (doc) => {
      const intake = await import('./intake-slides.mjs');
      if ([file, outline, slides].filter((v) => v !== undefined).length !== 1) throw new EngineError('BAD_REQUEST', 'give one of: a file, an outline or slides');
      const read = file !== undefined ? await intake.readPresentation(file, slideReading())
        : {format: 'outline', slides: outline !== undefined ? intake.parseOutline(outline) : intake.parseOutline(outlineOf(slides))};
      const plan = intake.planSlides(doc, {slides: read.slides, images});
      return {format: read.format, ...plan, warnings: [...(read.warnings ?? []), ...plan.warnings]};
    }),
    readPresentation: async (file) => (await import('./intake-slides.mjs')).readPresentation(file, slideReading()),
    /** Imports a picture of each page of a local presentation, in order, for `planSlides({images})` (media/slide-pages.mjs). */
    async importSlidePages(id, file, {signal} = {}) {
      localOnly('rendering presentation pages');
      store.get(id);
      const {renderPresentationPages} = await import('./media/slide-pages.mjs');
      const dir = mkdtempSync(tempPrefix('pages'));
      try {
        const assetIds = [], warnings = [];
        const pages = await renderPresentationPages(file, dir, {env: deps.env, run: deps.pdfRun, pdfjsRun: deps.pdfjsRun, officeRun: deps.officeRun, signal, onWarning: (w) => warnings.push(w)});
        for (const page of pages) assetIds.push((await take(id, page, {})).asset.id);
        return {assetIds, revision: store.get(id).revision, ...(warnings.length ? {warnings} : {})};
      } finally {
        rmSync(dir, {recursive: true, force: true});
      }
    },
    planCapture: async (input) => (await import('./intake-capture.mjs')).planCapture(input),
    planFromCapture: (id, input) => onHead(id, async (doc) => (await import('./intake-capture.mjs')).planFromCapture(doc, input)),
    /**
     * Captures listed pages in a headless browser, imports the pictures and proposes scenes; nothing is applied. Only the
     * validated plan runs: no commands or scripts. A caller acting for an agent or over the network (`agent`) needs the
     * operator's DRISHYAFORGE_CAPTURE=on and may open only pages on this computer.
     */
    async runCapture(id, {url, scenarios} = {}, {agent = false, allowRemote = false, signal} = {}) {
      localOnly('capturing pages');
      if (agent && (deps.env ?? process.env).DRISHYAFORGE_CAPTURE !== 'on') {
        throw new EngineError('NOT_ENTITLED', 'capturing through this interface is off; the person can set DRISHYAFORGE_CAPTURE=on, or run "df captureRun" themselves');
      }
      store.get(id);
      const {planCapture, planFromCapture} = await import('./intake-capture.mjs');
      const {config, captions} = planCapture({episode: 'capture', url, scenarios, allowRemote: !agent && allowRemote});
      if (!config) throw new EngineError('BAD_REQUEST', 'list at least one scenario with a step');
      const {runCapture} = await import('./capture-run.mjs');
      const dir = mkdtempSync(tempPrefix('capture'));
      try {
        const manifest = await runCapture(config, {outDir: dir, env: deps.env, chromium: deps.chromium, ffmpeg: deps.ffmpeg, ffprobe: deps.ffprobe, signal});
        const assets = {};
        for (const result of Object.values(manifest.scenarios)) {
          for (const item of result.recording ? [result.recording] : result.screenshots) assets[item.file] = (await take(id, path.join(dir, item.file), {})).asset.id;
        }
        const plan = await onHead(id, async (doc) => planFromCapture(doc, {manifest, assets, captions}));
        return {...plan, assets, ...(manifest.blocked ? {blocked: manifest.blocked, warnings: [`requests to other hosts were blocked, so parts of the page may be missing: ${manifest.blocked.join(', ')}`]} : {})};
      } finally {
        rmSync(dir, {recursive: true, force: true});
      }
    },

    // Assets and rights. Searches use held material only; nothing is downloaded.
    async planAssets(id, needs, {intent} = {}) {
      const {doc} = store.get(id);
      const {planAssets} = await import('./assets/discovery.mjs');
      return planAssets(needs, {userAssets: doc.assets, catalog: catalogDir ? await held() : undefined, intent});
    },
    async findSound(id, wanted) {
      const {doc} = store.get(id);
      const {findSound} = await import('./assets/sound.mjs');
      return findSound(wanted ?? {}, {userAssets: doc.assets, catalog: catalogDir ? await held() : undefined});
    },
    searchCatalog: async (query = '', options = {}) => (await held()).search(query, options),
    /** Deletions are a person's: the catalogue may be the only record of a licence. */
    removeCatalogItem: async (key) => ({removed: (await held()).remove(key)}),
    purgeCatalog: async () => ({removed: (await held()).purgeExpired()}),
    /** A person's declaration about a file they hold, then an ordinary import. Never offered to agents. */
    async importCleared(id, file, declaration) {
      const {clearedImport} = await import('./assets/sound.mjs');
      const cleared = clearedImport(file, declaration);
      return take(id, cleared.file, {rights: cleared.rights});
    },
    /** What a person accepts about one asset for one use. It is their statement, kept beside the project, not proof. */
    async confirmAssetRights(id, assetId, {use, accepts, by, note, permission, confirm} = {}) {
      if (confirm !== true) throw new EngineError('BAD_REQUEST', 'a person must confirm');
      const asset = await judged(store.get(id).doc, assetId);
      const {confirmUse} = await import('./assets/gate.mjs');
      const made = confirmUse({assetId, sha256: asset.sha256, use, accepts, by, note, permission});
      writeJson(confirmationsFile(id), [...confirmationsOf(id), made]);
      return made;
    },
    async deliverableReport(id, {use, modify} = {}) {
      const {revision, doc} = store.get(id);
      const {deliverableReport} = await import('./assets/gate.mjs');
      // Lines a render will record are judged then, when the voice that speaks them is known.
      const pendingNarration = doc.brief.narration?.mode === 'tts'
        ? doc.timeline.scenes.flatMap((s) => s.narration ?? []).filter((n) => !n.assetId && n.text.trim()).length : 0;
      return {revision, pendingNarration, ...deliverableReport(doc, {use, modify, confirmations: confirmationsOf(id), consents: consentsOf(id)})};
    },
    listVoiceConsents: (id) => consentsOf(id),
    /** A person's record that someone agreed to their voice being used, or its withdrawal. Never offered to agents. */
    async recordVoiceConsent(id, {confirm, voice, ...declared} = {}) {
      if (confirm !== true) throw new EngineError('BAD_REQUEST', 'a person must confirm');
      const {doc} = store.get(id);
      const {makeConsent, voiceKey} = await import('./assets/voice.mjs');
      // An asset id names that recording, or the service voice that made it.
      const asset = doc.assets.find((a) => a.id === voice);
      const made = makeConsent({...declared, voice: asset ? voiceKey(asset.rights, asset.sha256) : voice});
      writeJson(consentsFile(id), [...consentsOf(id), made]);
      return made;
    },

    // What can be asked of the voices here, and what each line of this project would get. Nothing is sent.
    async voicePlan(id) {
      const {revision, doc} = store.get(id);
      const env = deps.env ?? process.env;
      const {voicePlan} = await import('./render/narration.mjs');
      const {voiceOptions} = await import('./audio/language.mjs');
      const languages = [...new Set(['en', 'hi', 'gu', ...doc.timeline.scenes.flatMap((s) => (s.narration ?? []).map((n) => String(n.language ?? doc.brief.language ?? 'en')))])];
      return {revision, ...voicePlan(doc, {env, localOnly: localVoiceOnly}), available: voiceOptions({env, languages, localOnly: localVoiceOnly})};
    },

    // Rigs, mouth cues and timing.
    /** `content` is the text of a rig file. Proposes the project's rigs with this one; applying saves it. */
    importRig: (id, content, {replace} = {}) => onHead(id, async (doc) => {
      const {rig, characters} = (await import('./rig-import.mjs')).importRig(doc, content, {replace});
      return {rig, ops: [{op: 'setCharacters', characters}]};
    }),
    /**
     * Mouth cues per line. `timings` maps line ids to word times, or to an aligner's {words, phones}; with `align`, recorded
     * lines without one are aligned locally. Phone-timed cues follow the sounds; the rest are guesses and marked approximate.
     */
    proposeMouthCues: (id, timings, {align} = {}) => onHead(id, async (doc) => {
      if (!align && (!timings || typeof timings !== 'object' || Array.isArray(timings))) throw new EngineError('BAD_REQUEST', 'give the word times of each line, by line id');
      const supplied = Object.fromEntries(await Promise.all(Object.entries(timings ?? {}).map(async ([line, value]) => [line, await timingOf(value)])));
      const known = align ? {...await alignRecordings(id, doc, supplied), ...supplied} : supplied;
      const scenes = (await import('./rig-mouth.mjs')).projectMouthCues(doc, known);
      return {
        ops: scenes.filter((s) => s.cues.length).map((s) => ({op: 'updateScene', sceneId: s.sceneId, changes: {mouthCues: s.cues}})),
        missing: scenes.flatMap((s) => s.missing), phoneTimed: scenes.flatMap((s) => s.phoneTimed), approximate: scenes.flatMap((s) => s.approximate),
        warnings: scenes.flatMap((s) => s.warnings),
      };
    }),
    /** A narration line's own words, timed from `timings`. */
    async alignLine(id, lineId, timings) {
      const {revision, doc} = store.get(id);
      const line = doc.timeline.scenes.flatMap((s) => s.narration ?? []).find((n) => n.id === lineId);
      if (!line) throw new EngineError('NOT_FOUND', 'no such narration line');
      const {alignWords} = await import('./audio/word-timings.mjs');
      let words = await wordsOf(timings);
      // Timings count from the start of the file; only those of the part this line plays belong to it.
      if (line.in !== undefined || line.out !== undefined) words = (await import('./narration-edit.mjs')).playedWords({segments: [{words}]}, line);
      return {revision, lineId, ...alignWords(line.text, words, {seconds: line.out ?? (line.seconds === undefined ? undefined : (line.in ?? 0) + line.seconds)})};
    },
    // Listening to the project's own sound on this computer. Each proposes; nothing is saved until applied.
    detectBeats: (id, assetId, {minBpm, maxBpm, signal} = {}) => onHead(id, (doc) => findBeats({projectDir: projectDir(id), doc, assetId, minBpm, maxBpm, signal, ffmpeg: deps.ffmpeg})),
    transcribeLocal: (id, assetId, {language, signal} = {}) => onHead(id, (doc) => transcribeAsset({projectDir: projectDir(id), doc, assetId, language, signal, ffmpeg: deps.ffmpeg, env: deps.env, run: deps.speechRun})),
    alignLocal: (id, lineId, {signal} = {}) => onHead(id, (doc) => alignTake({projectDir: projectDir(id), doc, lineId, signal, ffmpeg: deps.ffmpeg, env: deps.env, run: deps.speechRun})),
    proposeBeatEdits: (id, {trackId, maxShift, minGap} = {}) => onHead(id, async (doc) => {
      const beats = storedBeats(doc, trackId);
      if (!beats) throw new EngineError('BAD_REQUEST', 'this sound has no beat markers yet; detect beats or set them first');
      return (await import('./audio/beat-edit.mjs')).proposeBeatEdits(doc, {trackId, beats, maxShift, minGap});
    }),
    cueMusic: (id, {trackId, cueSeconds, atSeconds, sceneId} = {}) => onHead(id, async (doc) => (await import('./audio/beat-edit.mjs')).cueMusic(doc, {trackId, cueSeconds, atSeconds, sceneId, beats: storedBeats(doc, trackId)})),
    /**
     * Who or what is in an image or a clip, per sampled moment, found on this computer (engine/subjects). Source
     * seconds and fractions of the frame. A moment with nothing found is left out; nothing is invented.
     */
    detectSubjects: (id, {assetId, from, to, rate, signal} = {}) => onHead(id, (doc) => look(id, assetOf(doc, assetId), {from, to, rate, signal})),
    /**
     * Reframing from a subject box per moment (supplied, or with `detect` found by the local detector), or
     * stabilisation from the camera's motion per frame (supplied, or with `analyse` measured by the person's own
     * ffmpeg). Times are source seconds. Supplied boxes are used as they are.
     */
    proposeFraming: (id, {sceneId, layerId, subjects, detect, motion, analyse, smoothing, rate, signal} = {}) => onHead(id, async (doc) => {
      const scene = doc.timeline.scenes.find((s) => s.id === sceneId);
      const layer = scene?.layers?.find((l) => l.id === layerId);
      if (!layer) throw new EngineError('NOT_FOUND', 'no such layer');
      const reframing = subjects !== undefined || !!detect;
      if (layer.type !== 'video' && !(layer.type === 'image' && reframing)) throw new EngineError('UNSUPPORTED', 'framing applies to video layers, and reframing to image layers too');
      if ([subjects, detect || undefined, motion, analyse || undefined].filter((v) => v !== undefined).length !== 1) throw new EngineError('BAD_REQUEST', 'give one of: subjects, detect, motion or analyse');
      const framing = await import('./framing-plan.mjs');
      const change = (changes, warnings = []) => ({ops: [{op: 'updateLayer', sceneId, layerId, changes}], warnings});
      if (reframing) {
        if (layer.fit === 'contain') throw new EngineError('UNSUPPORTED', 'a contained picture already shows its whole frame; set fit to cover to reframe it');
        const warnings = Object.values(layer.formats ?? {}).some((f) => f.focus !== undefined) ? ['shapes with a focus set by hand keep it'] : [];
        let boxes = subjects, found, options = {smoothing};
        if (detect) {
          const asset = assetOf(doc, layer.assetId);
          const from = layer.in ?? 0;
          const played = sourceSeconds(layer, layer.duration ?? scene.duration - (layer.at ?? 0));
          const to = layer.type === 'video' ? Math.min(asset.duration ?? from + played, from + played) : undefined;
          // The narrowest shape asked for decides whether two subjects can be framed together.
          const aspect = (asset.width || 16) / (asset.height || 9);
          const keep = Math.min(1, ...(doc.brief.formats ?? FORMATS).map((f) => { const c = canvasSize(f, doc); return c.width / c.height / aspect; }));
          found = await look(id, asset, {from, to, rate, keep, signal});
          if (!found.samples.length) throw new EngineError('NOTHING_TO_DO', `no subject was detected in ${found.looked} sampled picture${found.looked > 1 ? 's' : ''}; the framing is unchanged. Supply subject boxes instead`);
          if (found.empty) warnings.push(`no subject was detected in ${found.empty} of ${found.looked} sampled pictures; the framing moves evenly across them`);
          // Aim at the face where there is one, and at the upper body of a person without one.
          boxes = found.samples.map(({t, box, face, label}) => ({t, box: face ? {x: box.x, w: box.w, y: face.y, h: face.h} : label === 'person' ? {...box, h: box.h * 0.6} : box}));
          options = {smoothing, deadband: 0.02, cut: 0.3};
        }
        const keys = framing.planFocusTrack(boxes, options);
        const kept = framing.subjectTrack(found ? found.samples : boxes);
        const summary = found ? {detected: {looked: found.looked, empty: found.empty, subjects: [...new Set(found.samples.map((s) => s.label))]}} : {};
        if (layer.type === 'image') return {...change({focus: {x: keys[0].x, y: keys[0].y}, subjects: kept.slice(0, 1)}, warnings), ...summary};
        return {...change({focusTrack: keys, subjects: kept}, warnings), ...summary};
      }
      let measured = motion;
      if (analyse) {
        if (localVoiceOnly) throw new EngineError('NOT_AVAILABLE', 'local motion analysis is not offered to remote callers; supply the motion');
        const asset = assetOf(doc, layer.assetId);
        const {sourcePath} = await import('./render/preflight.mjs');
        const {analyseMotion} = await import('./media/motion.mjs');
        measured = await analyseMotion({file: sourcePath(projectDir(id), asset), fps: asset.fps, width: asset.width, height: asset.height, given: deps.fullFfmpeg, env: deps.env});
      }
      const {keys, warnings} = framing.planStabilisation(measured, {smoothing});
      if (analyse) warnings.push('measured shake is corrected sideways and up and down only; for rotation too, derive a "stabilize" copy of the clip');
      return change({stabilize: {keys}}, warnings);
    }),
    /**
     * Where every layer and caption sits at `time`, computed without rendering and measured from font metrics, with
     * what collides, overflows or leaves the safe area (`problems`, and `everywhere` for the whole video).
     */
    async getLayout(id, {format, time = 0, revision} = {}) {
      if (!FORMATS.includes(format)) throw new EngineError('BAD_REQUEST', `choose a format: ${FORMATS.join(', ')}`);
      const project = store.get(id, revision);
      const doc = migrateDocument(project.doc);
      const {inspectLayout} = await import('./layout-report.mjs');
      return {revision: project.revision, format, output: outputSettings(doc, format), ...await inspectLayout(doc, {format, time, projectDir: projectDir(id), env: deps.env})};
    },
    /** Each shape laid out on its own (compose.mjs); proposes per-shape boxes and applies nothing. */
    proposeComposition: (id, {formats, sceneId, replace} = {}) => onHead(id, async (doc) => {
      const [{composeShapes}, {fontMeasure}] = await Promise.all([import('./compose.mjs'), import('./fonts/measure.mjs')]);
      return composeShapes(migrateDocument(doc), {formats, sceneId, replace, measure: fontMeasure({env: deps.env})});
    }),
    getSourceTimeMap(id, assetId) {
      const {revision, doc} = store.get(id);
      assetOf(doc, assetId);
      return {revision, assetId, spans: sourceTimeMap(doc, assetId)};
    },
    /** For the embedding application; custom templates for everyone else are files in the workspace's templates folder. */
    registerTemplate: async (definition) => (await import('./templates/index.mjs')).registerTemplate(definition),

    /**
     * Queues a render of chosen formats only. A final render needs a person's approval of this exact revision's preview,
     * and of its storyboard when it has one.
     * `start: false` leaves the job queued for a separate worker.
     */
    requestRender(id, {formats, quality = 'preview', revision, start = true, media, resume} = {}) {
      // A retry renders what the stopped job asked for, and passes every check below again.
      if (resume && autoRecovery()) recover(dir, {projectId: id});
      const old = resume ? readJob(projectDir(id), resume) : undefined;
      if (old) ({formats, quality, revision} = old);
      const project = store.get(id, revision);
      if (!['preview', 'final'].includes(quality)) throw new EngineError('BAD_REQUEST', 'quality must be preview or final');
      const chosen = formats ?? (project.doc.brief.formats.length === 1 ? project.doc.brief.formats : null);
      if (!chosen?.length || !chosen.every((f) => FORMATS.includes(f))) throw new EngineError('BAD_REQUEST', `choose formats from: ${FORMATS.join(', ')}`);
      if (!project.doc.timeline.scenes.length) throw new EngineError('NOTHING_TO_RENDER', 'the timeline has no scenes');
      if (quality === 'final') {
        assertContinuity(project.doc);
        assertMotion(project.doc);
        assertStoryboardApproved(projectDir(id), project.doc);
        store.assertFinalApproved(id, {revision: project.revision, formats: chosen});
      }
      if (old && old.hash !== project.hash) throw new EngineError('STALE_APPROVAL', 'the revision this job rendered has changed; start a new render');
      admit(id)();
      const quota = limits.projectBytes || limits.tenantBytes ? {projectBytes: limits.projectBytes, tenantBytes: limits.tenantBytes} : undefined;
      // Consent to paid voices is only ever the one given with this request.
      const jobId = old ? resumeJob(projectDir(id), resume, {media: consented(media), localVoiceOnly, maxRenders: limits.maxRenders, quota})
        : createJob(projectDir(id), {projectId: id, revision: project.revision, hash: project.hash, formats: [...new Set(chosen)], quality, media: consented(media), localVoiceOnly, maxRenders: limits.maxRenders, quota});
      if (start) (deps.startWorker ?? startWorker)(projectDir(id), jobId);
      return readJob(projectDir(id), jobId);
    },
    getJob: (id, jobId) => readJob(projectDir(id), jobId),
    listJobs: (id) => listJobs(projectDir(id)),
    /**
     * A finished job's QA report, checked against what it claims to describe. `valid` needs the job's revision and
     * unchanged files; `current` says whether that revision is still the latest.
     */
    async getJobQa(id, jobId) {
      const job = readJob(projectDir(id), jobId);
      const folder = path.join(projectDir(id), 'exports', jobId);
      if (job.state !== 'done' || !existsSync(path.join(folder, 'qa.json'))) throw new EngineError('NOT_FOUND', 'this job has no QA report');
      const report = JSON.parse(readFileSync(path.join(folder, 'qa.json'), 'utf8'));
      const changed = [];
      for (const {name, sha256} of report.files ?? []) {
        const file = path.join(folder, path.basename(name));
        if (!existsSync(file) || await hashFile(file) !== sha256) changed.push(name);
      }
      const bound = report.revision === job.revision && report.documentHash === job.hash;
      return {jobId, revision: job.revision, hash: job.hash, current: store.get(id).hash === job.hash, valid: bound && !changed.length, changed, report};
    },
    cancelJob: (id, jobId) => cancelJob(projectDir(id), jobId),
    /** The absolute path of a finished artifact, only if it really belongs to this project's job. */
    artifactPath(id, jobId, name) {
      const job = readJob(projectDir(id), jobId);
      const artifact = job.state === 'done' && job.artifacts.find((a) => a.name === name);
      if (!artifact || path.basename(name) !== name) throw new EngineError('NOT_FOUND', 'no such file');
      return path.join(projectDir(id), 'exports', jobId, name);
    },
  };
};
