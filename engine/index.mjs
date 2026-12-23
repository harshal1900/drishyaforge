// The one programmatic API. CLI, MCP server and REST API call this and hold no engine logic of their own.
import path from 'node:path';
import {cancelJob, createJob, listJobs, readJob, startWorker} from './jobs.mjs';
import {openStore} from './store.mjs';
import {CLIENT_OPERATIONS} from './ops.mjs';
import {ANIMATIONS, DELIVERIES, EngineError, FORMATS, GENRES, LAYER_TYPES, NARRATION_MODES, SCHEMA_VERSION, SHOT_ROLES, STYLES, TRANSITIONS} from './schema.mjs';
import {editingCapabilities} from './editing.mjs';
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
const consented = (media) => (media?.consent === true && media.maxUsd >= 0 && Number.isFinite(media.maxUsd) ? {consent: true, maxUsd: media.maxUsd} : undefined);

/** Slides given as data go through the same outline reader as typed ones, so they meet the same limits. */
const outlineOf = (slides) => {
  if (!Array.isArray(slides)) throw new EngineError('BAD_REQUEST', 'slides must be a list');
  const line = (v) => String(v ?? '').replace(/\s+/g, ' ').replace(/^-{3,}|^#+/, '').trim();
  return slides.map((s) => [`# ${line(s?.title)}`, ...(Array.isArray(s?.points) ? s.points : []).map((p) => `- ${line(p)}`), ...(s?.notes ? [`Notes: ${line(s.notes)}`] : [])].join('\n')).join('\n');
};

/** `catalogDir` is the asset catalogue; only the default single-user engine gets the workspace's, so tenants never share it. */
export const createEngine = ({dir, catalogDir = dir === undefined ? ws('assets') : undefined, deps = {}} = {}) => {
  dir ??= ws('projects');
  const store = openStore(dir);
  const projectDir = (id) => store.projectDir(id);
  const inspect = deps.inspect ?? (async (file) => (await import('./media/probe.mjs')).probe(file));

  /** Planners propose against the head; applying uses the `baseRevision` returned here. */
  const onHead = (id, plan) => { const project = store.get(id); return Promise.resolve(plan(project.doc, project)).then((result) => ({baseRevision: project.revision, ...result})); };
  const assetOf = (doc, assetId) => doc.assets.find((a) => a.id === assetId) ?? (() => { throw new EngineError('NOT_FOUND', 'no such asset'); })();

  const clientOps = (ops) => {
    const refused = (Array.isArray(ops) ? ops : []).find((o) => !CLIENT_OPERATIONS.includes(o?.op));
    if (refused) throw new EngineError('OP_UNKNOWN', `unknown or reserved operation "${refused?.op}"`);
    return ops;
  };

  return {
    capabilities: () => ({
      schemaVersion: SCHEMA_VERSION, formats: FORMATS, genres: GENRES, styles: STYLES, layerTypes: LAYER_TYPES, shotRoles: SHOT_ROLES,
      transitions: TRANSITIONS, animations: ANIMATIONS, narrationModes: NARRATION_MODES, deliveries: DELIVERIES, operations: CLIENT_OPERATIONS, ...editingCapabilities(),
      contractVersion: CONTRACT_VERSION, capabilityGroups: CAPABILITY_GROUPS,
    }),
    createProject: (input) => store.create(migrateDocument(input)),
    listProjects: (options) => store.list(options),
    getProject: (id, revision) => {
      const project = store.get(id, revision);
      return {...project, doc: migrateDocument(project.doc)};
    },
    renameProject: (id, name) => store.rename(id, name),
    duplicateProject: (id, name) => store.duplicate(id, name),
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
    importAsset: (id, file, {rights, origin, maxBytes} = {}) => store.importAsset(id, file, {rights, origin, maxBytes, inspect, scan: deps.scan}),
    setAssetRights: (id, assetId, rights, options) => store.setAssetRights(id, assetId, rights, options),
    /** New working media from an asset (see media/derive.mjs). Runs FFmpeg, one job at a time. */
    async deriveAsset(id, assetId, {type, options} = {}, {signal, maxBytes} = {}) {
      const asset = store.get(id).doc.assets.find((a) => a.id === assetId);
      if (!asset) throw new EngineError('NOT_FOUND', 'no such asset');
      const {derive} = await import('./media/derive.mjs');
      return derive({projectDir: projectDir(id), asset, type, options, signal, maxBytes, run: deps.ffmpeg, filters: deps.filters,
        importFile: (file, info) => store.importAsset(id, file, {...info, maxBytes, inspect, scan: deps.scan})});
    },
    approve: (id, input) => store.approve(id, input),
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
    /** With no sources, claims or script, checks the project's own words against its recorded research. */
    checkResearch: (id, {sources, claims, script} = {}) => onHead(id, async (doc) => {
      const research = await import('./editorial-research.mjs');
      return sources === undefined && claims === undefined && script === undefined ? research.checkDocumentClaims(doc) : research.checkResearch({sources, claims, script});
    }),
    /** Held material only. The shared catalogue is read only when this engine was given one. */
    planBroll: (id, {intent, perMoment} = {}) => onHead(id, async (doc) => {
      const catalog = catalogDir ? (await import('./assets/catalog.mjs')).openCatalog(catalogDir).all() : [];
      return (await import('./editorial-broll.mjs')).planBroll(doc, {catalog, intent, perMoment});
    }),
    /** A follow-up such as "shorten the part where I say ...". May use a model the person configured (`options.provider`). */
    proposeRevision: async (id, input = {}) => (await import('./editorial-revision.mjs')).proposeRevision({...input, project: store.get(id)}),
    planVariant: (id, input = {}) => onHead(id, async (doc) => (await import('./editorial-variants.mjs')).planVariant(doc, input)),
    /** Local checks only, unless the embedding code passes its own `sample` and `analyser` with the person's `consent`. */
    reviewRender: async (id, {jobId, ...options} = {}) => (await import('./editorial-review.mjs'))
      .reviewRender({...options, project: store.get(id), job: jobId ? readJob(projectDir(id), jobId) : undefined}),
    async analyseFootage(id, assetId, options = {}) {
      const project = store.get(id);
      assetOf(project.doc, assetId);
      return (await import('./editorial-review.mjs')).analyseFootage({...options, project, assetId});
    },
    /** `file` is read from this computer, so a caller offering it to others must confine it first. */
    planSlides: (id, {file, outline, slides, images} = {}) => onHead(id, async (doc) => {
      const intake = await import('./intake-slides.mjs');
      if ([file, outline, slides].filter((v) => v !== undefined).length !== 1) throw new EngineError('BAD_REQUEST', 'give one of: a file, an outline or slides');
      const read = file !== undefined ? await intake.readPresentation(file)
        : {format: 'outline', slides: outline !== undefined ? intake.parseOutline(outline) : intake.parseOutline(outlineOf(slides))};
      return {format: read.format, ...intake.planSlides(doc, {slides: read.slides, images})};
    }),
    readPresentation: async (file) => (await import('./intake-slides.mjs')).readPresentation(file),
    planCapture: async (input) => (await import('./intake-capture.mjs')).planCapture(input),
    planFromCapture: (id, input) => onHead(id, async (doc) => (await import('./intake-capture.mjs')).planFromCapture(doc, input)),

    /**
     * Queues a render of chosen formats only. A final render needs a person's approval of this exact revision's preview.
     * `start: false` leaves the job queued for a separate worker.
     */
    requestRender(id, {formats, quality = 'preview', revision, start = true, media} = {}) {
      const project = store.get(id, revision);
      if (!['preview', 'final'].includes(quality)) throw new EngineError('BAD_REQUEST', 'quality must be preview or final');
      const chosen = formats ?? (project.doc.brief.formats.length === 1 ? project.doc.brief.formats : null);
      if (!chosen?.length || !chosen.every((f) => FORMATS.includes(f))) throw new EngineError('BAD_REQUEST', `choose formats from: ${FORMATS.join(', ')}`);
      if (!project.doc.timeline.scenes.length) throw new EngineError('NOTHING_TO_RENDER', 'the timeline has no scenes');
      if (quality === 'final' && !store.isApproved(id, 'preview', project.revision)) throw new EngineError('APPROVAL_REQUIRED', 'a person must approve the preview of this revision first');
      const jobId = createJob(projectDir(id), {projectId: id, revision: project.revision, hash: project.hash, formats: [...new Set(chosen)], quality, media: consented(media)});
      if (start) (deps.startWorker ?? startWorker)(projectDir(id), jobId);
      return readJob(projectDir(id), jobId);
    },
    getJob: (id, jobId) => readJob(projectDir(id), jobId),
    listJobs: (id) => listJobs(projectDir(id)),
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
