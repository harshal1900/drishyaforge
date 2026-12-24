// The typed JSON API. Every route goes through the engine; nothing here keeps its own project state.
import {existsSync} from 'node:fs';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import path from 'node:path';
import {tempPrefix} from '../engine/owner.mjs';
import {planningUsage} from '../engine/usage.mjs';
import {creditsText} from '../engine/assets/rights.mjs';
import {editorContext} from '../engine/brain/editor.mjs';
import {creditConsumption, redactCosts, sentAsIs} from '../engine/costs.mjs';
import {canvasSize, outputSettings} from '../engine/output.mjs';
import {emptyDocument, EngineError, FORMATS, validateDocument} from '../engine/schema.mjs';
import {exportCues} from '../engine/text-export.mjs';
import {toSrt, toTranscriptText, toVtt} from '../engine/timing.mjs';
import {editorialRoutes} from './editorial.mjs';
import {confined, fail, MIME, readJsonBody, sendFile, sendJson, sendText, streamToFile, uploadName} from './http.mjs';
import {providerRoutes, renderConsent} from './providers.mjs';

const RIGHTS = ['owned', 'licensed', 'public-domain', 'unverified'];
const ACTIVE = (job) => !['done', 'failed', 'cancelled'].includes(job.state) && !job.stale;

/** Rejects unknown or wrongly typed fields. `?` marks an optional field. */
const shape = (body, spec) => {
  const extra = Object.keys(body).find((k) => !(k in spec) && !(`${k}?` in spec));
  if (extra) fail('BAD_REQUEST', `unknown field "${extra}"`);
  for (const [key, type] of Object.entries(spec)) {
    const name = key.replace('?', '');
    const value = body[name];
    if (value === undefined && key.endsWith('?')) continue;
    const ok = type === 'array' ? Array.isArray(value)
      : type === 'object' ? value !== null && typeof value === 'object' && !Array.isArray(value)
      : type === 'integer' ? Number.isInteger(value)
      : typeof value === type;
    if (!ok) fail('BAD_REQUEST', `"${name}" must be ${type === 'array' || type === 'object' || type === 'integer' ? 'an' : 'a'} ${type}`);
  }
  return body;
};
// Transcript edits of long footage are the largest bodies.
const body = async (ctx, spec) => shape(await readJsonBody(ctx.req, 4 * 1024 ** 2), spec);

const publicAsset = ({file, ...asset}) => asset;
const publicDoc = (doc) => ({...doc, assets: doc.assets.map(publicAsset)});
const publicJob = ({pid, projectId, artifacts = [], ...job}) => ({...job, artifacts: artifacts.map(({name, kind, format, bytes}) => ({name, kind, format, bytes}))});

const rightsWarnings = async (modules, doc) => {
  const check = (await modules.assets())?.checkRights;
  return doc.assets.flatMap((asset) => {
    const status = asset.rights?.status ?? 'unverified';
    const notes = status === 'unverified' ? ['rights are not verified'] : [];
    if (check) {
      try {
        const result = check(asset.rights ?? {status}) ?? {};
        const found = [result.problems, result.reasons, result.warnings].find(Array.isArray) ?? [];
        notes.push(...found.map((p) => String(p?.message ?? p)));
        if ((result.ok === false || result.allowed === false) && !found.length) notes.push('use is not cleared for export');
      } catch (error) { notes.push(`rights check failed: ${error.message}`); }
    }
    return notes.length ? [{assetId: asset.id, name: asset.name ?? asset.id, notes: [...new Set(notes)]}] : [];
  });
};

const view = async (ctx, id, revision) => {
  const project = ctx.engine.getProject(id, revision);
  return {...project, doc: publicDoc(project.doc), warnings: await rightsWarnings(ctx.modules, project.doc)};
};

const checkBase = (ctx, id, baseRevision) => {
  if (ctx.engine.getProject(id).revision !== baseRevision) fail('REVISION_CONFLICT', 'the project changed since you opened it; reload it');
};

/** A proposal as the UI shows it: what would change, against which revision. */
const proposal = (ctx, id, ops) => {
  const {doc, ...result} = ctx.engine.proposeEdit(id, ops);
  return {...result, ops, changes: result.changes.map((c) => ({...c}))};
};

const cleanBrief = (brief) => {
  if (brief === undefined) return undefined;
  const problems = validateDocument(emptyDocument(brief));
  if (problems.length) throw new EngineError('VALIDATION_FAILED', problems.map((p) => `${p.path} ${p.message}`).slice(0, 3).join('; '), problems);
  for (const key of ['goal', 'audience', 'language']) {
    if (brief[key] !== undefined && (typeof brief[key] !== 'string' || brief[key].length > 2000)) fail('BAD_REQUEST', `brief.${key} must be text of at most 2000 characters`);
  }
  return brief;
};

const activeJobs = (engine) => engine.listProjects({includeArchived: true}).flatMap((p) => engine.listJobs(p.id)).filter(ACTIVE);

const startRender = async (ctx, id, {formats, quality, revision, media, resume}) => {
  if (!ctx.modules.renderer()) fail('UNAVAILABLE', 'the renderer is not installed in this build');
  const unique = [...new Set(formats)];
  // Asking twice for the same render returns the running job instead of starting another.
  const same = ctx.engine.listJobs(id).find((j) => ACTIVE(j) && j.revision === revision && j.quality === quality && !!j.media === !!media && [...j.formats].sort().join() === [...unique].sort().join());
  if (same) return publicJob(same);
  if (activeJobs(ctx.engine).length >= ctx.limits.maxActiveJobs) fail('BUSY', 'wait for a running render to finish, or cancel it');
  if (ctx.entitlements?.check) {
    const verdict = await ctx.entitlements.check(ctx.user, 'render', {projectId: id, formats: unique, quality, revision});
    if (verdict?.allowed !== true) fail('QUOTA_EXCEEDED', verdict?.reason ?? 'your plan does not allow this render');
  }
  return publicJob(ctx.engine.requestRender(id, {formats: unique, quality, revision, media, resume, start: ctx.startWorkers}));
};

const assetInfo = (req) => {
  let info;
  try { info = JSON.parse(Buffer.from(String(req.headers['x-df-asset'] ?? ''), 'base64url').toString('utf8')); } catch { fail('BAD_REQUEST', 'the X-DF-Asset header must be base64url JSON'); }
  shape(info, {name: 'string', rights: 'object'});
  const rights = shape(info.rights, {status: 'string', 'license?': 'string', 'source?': 'string', 'author?': 'string', 'consent?': 'boolean', 'expiresAt?': 'string', 'voiceType?': 'string'});
  if (!RIGHTS.includes(rights.status)) fail('BAD_REQUEST', `rights.status must be one of: ${RIGHTS.join(', ')}`);
  for (const value of Object.values(rights)) if (typeof value === 'string' && value.length > 500) fail('BAD_REQUEST', 'rights text is too long');
  const name = uploadName(info.name);
  const extension = path.extname(name);
  // A browser may say nothing about the type; if it names one, it has to fit the extension. The bytes are checked at import.
  const declared = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (declared && declared !== 'application/octet-stream' && declared !== MIME[extension].split(';')[0]) fail('BAD_SOURCE', `the content type ${declared.slice(0, 80)} does not fit a ${extension} file`);
  return {name, rights};
};

const credits = async (modules, doc) => {
  const creditsFor = (await modules.assets())?.creditsFor;
  if (creditsFor) {
    const value = await creditsFor(doc);
    return typeof value === 'string' ? value : creditsText(value);
  }
  const lines = doc.assets.map((a) => [a.name ?? a.id, a.rights?.creator, a.rights?.license, a.rights?.sourcePage, `rights: ${a.rights?.status ?? 'unverified'}`].filter(Boolean).join(' | '));
  return `Credits from the recorded asset details\n\n${lines.join('\n') || 'No imported assets.'}\n`;
};

/** A template may give operations, or whole scenes; anything else is refused. */
export const templateOps = (built) => {
  if (Array.isArray(built)) return built;
  if (Array.isArray(built?.ops)) return built.ops;
  const scenes = built?.scenes ?? built?.timeline?.scenes;
  if (!Array.isArray(scenes)) return fail('UNAVAILABLE', 'this template returned a result the studio cannot use');
  return [...(built.brief ? [{op: 'updateBrief', changes: built.brief}] : []), ...scenes.map((scene) => ({op: 'addScene', scene}))];
};

const plannerStatus = async (ctx) => {
  const brain = await ctx.modules.brain();
  if (!brain?.planRequest) return {available: false};
  const status = await brain.providerStatus?.(ctx.env);
  return {available: true, provider: status ? {id: String(status.id), remote: !!status.remote, configured: !!status.configured} : null};
};

const P = '([^/]+)';
const route = (method, pattern, handler) => ({method, pattern: new RegExp(`^/api/v1/${pattern}$`), handler});

export const ROUTES = [
  ...providerRoutes({route, body, P}),
  ...editorialRoutes({route, body, P, shape, proposal}),
  route('GET', 'session', (ctx) => ({mode: ctx.mode, user: {userId: ctx.user.userId, role: ctx.user.role}, canWrite: ctx.canWrite, csrf: ctx.csrf})),
  route('GET', 'capabilities', async (ctx) => {
    const audio = await ctx.modules.audio();
    let voice = null;
    try { voice = (await audio?.voiceCapabilities?.()) ?? null; } catch { voice = null; }
    return {
      mode: ctx.mode,
      engine: ctx.engine.capabilities(),
      features: {upload: ctx.modules.probe(), render: ctx.modules.renderer(), templates: !!(await ctx.modules.templates())?.listTemplates, audio: !!audio, assetLibrary: !!(await ctx.modules.assets())},
      planner: await plannerStatus(ctx),
      voice,
      limits: {maxUploadBytes: ctx.limits.maxUploadBytes, maxActiveJobs: ctx.limits.maxActiveJobs, extensions: Object.keys(MIME)},
    };
  }),
  route('GET', 'credits', (ctx) => {
    if (!ctx.hosted) fail('NOT_FOUND', 'credits belong to a hosted service');
    return creditConsumption(ctx.credits, ctx.user.tenantId);
  }),
  route('GET', 'templates', async (ctx) => {
    const module = await ctx.modules.templates();
    return module?.listTemplates ? {available: true, templates: await module.listTemplates()} : {available: false, templates: []};
  }),
  route('GET', 'projects', (ctx) => ctx.engine.listProjects({includeArchived: ctx.url.searchParams.get('archived') === '1'})),
  route('POST', 'projects', async (ctx) => {
    const {name, brief} = await body(ctx, {name: 'string', 'brief?': 'object'});
    if (!name.trim()) fail('BAD_REQUEST', 'give the project a name');
    const project = ctx.engine.createProject({name: name.trim(), brief: cleanBrief(brief)});
    return view(ctx, project.id);
  }),
  route('GET', `projects/${P}`, (ctx, id) => view(ctx, id)),
  route('PATCH', `projects/${P}`, async (ctx, id) => {
    const {name, archived} = await body(ctx, {'name?': 'string', 'archived?': 'boolean'});
    if (name !== undefined && !name.trim()) fail('BAD_REQUEST', 'the name cannot be empty');
    ctx.engine.getProject(id);
    if (name !== undefined) ctx.engine.renameProject(id, name.trim());
    if (archived !== undefined) ctx.engine.archiveProject(id, archived);
    return view(ctx, id);
  }),
  route('POST', `projects/${P}/duplicate`, async (ctx, id) => {
    const {name} = await body(ctx, {'name?': 'string'});
    return view(ctx, ctx.engine.duplicateProject(id, name?.trim() || undefined).id);
  }),
  route('GET', `projects/${P}/revisions`, (ctx, id) => ctx.engine.listRevisions(id)),
  route('GET', `projects/${P}/revisions/(\\d+)`, (ctx, id, n) => view(ctx, id, Number(n))),
  route('POST', `projects/${P}/restore`, async (ctx, id) => {
    const {revision, baseRevision} = await body(ctx, {revision: 'integer', baseRevision: 'integer'});
    checkBase(ctx, id, baseRevision);
    ctx.engine.restoreRevision(id, revision);
    return view(ctx, id);
  }),
  route('POST', `projects/${P}/propose`, async (ctx, id) => proposal(ctx, id, (await body(ctx, {ops: 'array'})).ops)),
  route('POST', `projects/${P}/edits`, async (ctx, id) => {
    const {ops, baseRevision, summary, source} = await body(ctx, {ops: 'array', baseRevision: 'integer', 'summary?': 'string', 'source?': 'string'});
    ctx.engine.applyEdit(id, ops, {baseRevision, summary, author: source === 'planner' ? 'planner, applied by a person' : 'human'});
    return view(ctx, id);
  }),
  route('POST', `projects/${P}/plan`, async (ctx, id) => {
    const {request, consent, context} = await body(ctx, {request: 'string', 'consent?': 'boolean', 'context?': 'object'});
    const editor = editorContext(context);
    if (!request.trim() || request.length > 4000) fail('BAD_REQUEST', 'describe the change in 1 to 4000 characters');
    const status = await plannerStatus(ctx);
    if (!status.available) fail('UNAVAILABLE', 'no planner is installed in this build; edit the storyboard directly');
    // Only a planner that says it stays on this server, or has no remote provider set up, runs without consent.
    const staysHere = status.provider && (!status.provider.remote || !status.provider.configured);
    if (!staysHere && consent !== true) fail('CONSENT_REQUIRED', 'confirm that the project text may be sent to the planning provider');
    const project = ctx.engine.getProject(id);
    let plan;
    try {
      // A hosted service plans through its tenant wrapper, which meters and caps model use. Without one, only the
      // offline planner runs there, so no customer request can spend the operator's money unmetered.
      plan = ctx.plan ? await ctx.plan(id, request.trim(), {consent: consent === true, context: editor})
        : await (await ctx.modules.brain()).planRequest({project, request: request.trim(), context: editor, ...(ctx.hosted ? {provider: 'offline'} : {onUsage: planningUsage(ctx.engine.projectDir(id))})});
    } catch (error) {
      if (error instanceof EngineError) throw error;
      console.error(`planner failed: ${error.message}`);
      fail('PLANNER_FAILED', 'the planner could not answer; try again or edit directly');
    }
    const result = {questions: plan.questions ?? [], explanation: String(plan.explanation ?? ''), provider: String(plan.provider?.id ?? plan.provider ?? 'unknown')};
    // Model output is untrusted: it is only ever checked by the engine and shown, never applied here.
    return plan.ops?.length ? {...result, ...proposal(ctx, id, plan.ops)} : {...result, ops: [], changes: [], baseRevision: project.revision};
  }),
  route('POST', `projects/${P}/template`, async (ctx, id) => {
    const {templateId, options} = await body(ctx, {templateId: 'string', 'options?': 'object'});
    const module = await ctx.modules.templates();
    if (!module?.buildFromTemplate) fail('UNAVAILABLE', 'templates are not installed in this build');
    const project = ctx.engine.getProject(id);
    const {script, assetIds, style, replace} = shape(options ?? {}, {'script?': 'string', 'assetIds?': 'array', 'style?': 'string', 'replace?': 'boolean'});
    const built = await module.buildFromTemplate(templateId, {doc: project.doc, script, assetIds, style, replace});
    const notes = [...(built.missing ?? []), ...(built.warnings ?? [])].map((n) => n.message);
    return {...proposal(ctx, id, templateOps(built)), questions: notes};
  }),
  route('POST', `projects/${P}/transcript`, async (ctx, id) => {
    const {assetId, text, format} = await body(ctx, {assetId: 'string', text: 'string', format: 'string'});
    const {transcriptOps} = await import('../engine/media/transcript.mjs');
    return proposal(ctx, id, transcriptOps(assetId, text, format));
  }),
  route('POST', `projects/${P}/cuts`, async (ctx, id) => {
    const {assetId, options} = await body(ctx, {assetId: 'string', 'options?': 'object'});
    const {proposeCutOps} = await import('../engine/audio/index.mjs');
    const project = ctx.engine.getProject(id);
    const {ops, notes} = proposeCutOps(project.doc, assetId, options);
    return ops.length ? {...proposal(ctx, id, ops), questions: notes}
      : {ops: [], changes: [], baseRevision: project.revision, questions: notes.length ? notes : ['No cuts to suggest.']};
  }),
  route('POST', `projects/${P}/assets`, async (ctx, id) => {
    if (!ctx.modules.probe()) fail('UNAVAILABLE', 'media inspection is not installed, so files cannot be accepted');
    ctx.engine.getProject(id);
    const {name, rights} = assetInfo(ctx.req);
    const folder = await mkdtemp(tempPrefix('upload'));
    try {
      const file = path.join(folder, name);
      const size = await streamToFile(ctx.req, file, ctx.limits.maxUploadBytes, {hold: (bytes) => ctx.engine.holdRoom?.(id, {bytes})});
      if (ctx.entitlements?.check) {
        const verdict = await ctx.entitlements.check(ctx.user, 'upload', {projectId: id, bytes: size});
        if (verdict?.allowed !== true) fail('QUOTA_EXCEEDED', verdict?.reason ?? 'your plan does not allow more storage');
      }
      const {asset, reused} = await ctx.engine.importAsset(id, file, {rights, origin: 'uploaded', maxBytes: ctx.limits.maxUploadBytes});
      return {asset: publicAsset(asset), reused, project: await view(ctx, id)};
    } finally {
      await rm(folder, {recursive: true, force: true});
    }
  }),
  route('PATCH', `projects/${P}/assets/${P}`, async (ctx, id, assetId) => {
    const {rights, baseRevision} = await body(ctx, {rights: 'object', baseRevision: 'integer'});
    shape(rights, {status: 'string', 'license?': 'string', 'source?': 'string', 'author?': 'string', 'consent?': 'boolean', 'expiresAt?': 'string', 'voiceType?': 'string'});
    for (const value of Object.values(rights)) if (typeof value === 'string' && value.length > 500) fail('BAD_REQUEST', 'rights text is too long');
    ctx.engine.setAssetRights(id, assetId, rights, {baseRevision});
    return view(ctx, id);
  }),
  route('POST', `projects/${P}/assets/${P}/derive`, async (ctx, id, assetId) => {
    if (!ctx.modules.probe()) fail('UNAVAILABLE', 'media tools are not installed, so files cannot be prepared');
    const {type, options} = await body(ctx, {type: 'string', 'options?': 'object'});
    const made = await ctx.engine.deriveAsset(id, assetId, {type, options}, {signal: AbortSignal.timeout(600_000)});
    return {...made, ...(made.asset ? {asset: publicAsset(made.asset)} : {}), project: await view(ctx, id)};
  }),
  route('GET', `projects/${P}/assets/${P}/content`, async (ctx, id, assetId) => {
    const asset = ctx.engine.getProject(id).doc.assets.find((a) => a.id === assetId);
    if (!asset) fail('NOT_FOUND', 'no such asset');
    const root = ctx.engine.projectDir(id);
    // `?proxy=1` serves the small editing copy when one has been made, else the original.
    const small = path.join(root, 'proxies', `${asset.id}.mp4`);
    await sendFile(ctx.req, ctx.res, confined(root, ctx.url.searchParams.get('proxy') === '1' && existsSync(small) ? small : path.join(root, asset.file)));
  }),
  route('GET', `projects/${P}/assets/${P}/waveform`, async (ctx, id, assetId) => {
    if (!ctx.modules.probe()) fail('UNAVAILABLE', 'media tools are not installed, so sound cannot be read');
    const asset = ctx.engine.getProject(id).doc.assets.find((a) => a.id === assetId);
    if (!asset) fail('NOT_FOUND', 'no such asset');
    const wanted = ctx.url.searchParams.get('buckets');
    const {waveform} = await import('../engine/media/waveform.mjs');
    return waveform({projectDir: ctx.engine.projectDir(id), asset, buckets: wanted === null ? undefined : Number(wanted), run: ctx.modules.ffmpeg, signal: AbortSignal.timeout(300_000)});
  }),
  route('GET', `projects/${P}/layout`, async (ctx, id) => {
    const format = ctx.url.searchParams.get('format'), time = Number(ctx.url.searchParams.get('time') ?? 0);
    if (!FORMATS.includes(format)) fail('BAD_REQUEST', `format must be one of: ${FORMATS.join(', ')}`);
    if (!Number.isFinite(time) || time < 0) fail('BAD_REQUEST', 'time must be seconds from 0');
    const wanted = ctx.url.searchParams.get('revision');
    const project = ctx.engine.getProject(id, wanted ? Number(wanted) : undefined);
    const {layerFrames} = await (await import('../engine/ts.mjs')).source('timeline/boxes.ts');
    return {revision: project.revision, format, output: outputSettings(project.doc, format), ...layerFrames(project.doc, {format, time, size: canvasSize(format, project.doc)})};
  }),
  route('GET', `projects/${P}/jobs`, (ctx, id) => ctx.engine.listJobs(id).map(publicJob)),
  route('POST', `projects/${P}/jobs`, async (ctx, id) => {
    const {formats, quality, revision, confirm, mediaConsent, maxMediaUsd, maxMediaCredits} = await body(ctx, {formats: 'array', quality: 'string', revision: 'integer', 'confirm?': 'boolean', 'mediaConsent?': 'boolean', 'maxMediaUsd?': 'number', 'maxMediaCredits?': 'number'});
    if (!formats.length || !formats.every((f) => FORMATS.includes(f))) fail('BAD_REQUEST', `choose formats from: ${FORMATS.join(', ')}`);
    if (!['preview', 'final'].includes(quality)) fail('BAD_REQUEST', 'quality must be preview or final');
    if (quality === 'final' && confirm !== true) fail('BAD_REQUEST', 'confirm the final render');
    checkBase(ctx, id, revision);
    const media = await renderConsent(ctx, id, {mediaConsent, maxMediaUsd, maxMediaCredits});
    return startRender(ctx, id, {formats, quality, revision, media});
  }),
  route('POST', `projects/${P}/jobs/${P}/cancel`, async (ctx, id, jobId) => {
    await body(ctx, {});
    return publicJob(ctx.engine.cancelJob(id, jobId));
  }),
  route('POST', `projects/${P}/jobs/${P}/retry`, async (ctx, id, jobId) => {
    const {mediaConsent, maxMediaUsd, maxMediaCredits} = await body(ctx, {'mediaConsent?': 'boolean', 'maxMediaUsd?': 'number', 'maxMediaCredits?': 'number'});
    const job = ctx.engine.getJob(id, jobId);
    if (ACTIVE(job) || job.state === 'done') fail('BAD_REQUEST', 'only a failed, cancelled or stopped render can be retried');
    const media = await renderConsent(ctx, id, {mediaConsent, maxMediaUsd, maxMediaCredits});
    return startRender(ctx, id, {formats: job.formats, quality: job.quality, revision: job.revision, resume: jobId, media});
  }),
  route('GET', `projects/${P}/jobs/${P}/qa`, (ctx, id, jobId) => ctx.engine.getJobQa(id, jobId)),
  route('GET', `projects/${P}/jobs/${P}/files/${P}`, async (ctx, id, jobId, name) => {
    const file = ctx.engine.artifactPath(id, jobId, name);
    const target = confined(ctx.engine.projectDir(id), file);
    // For metering. The size is of the whole file, even when only a range of it is requested.
    await ctx.recordDownload?.(ctx.user, {projectId: id, jobId, name, bytes: target.size, range: ctx.req.headers.range ?? null});
    // A render's JSON reports carry provider usage; a file that cannot be read as JSON is not passed on unfiltered.
    if (ctx.costsHidden && name.endsWith('.json')) {
      return sendText(ctx.res, 'application/json', JSON.stringify(redactCosts(JSON.parse(await readFile(target.file, 'utf8'))), null, 2) + '\n', name);
    }
    if (ctx.costsHidden && !sentAsIs(name)) fail('NOT_FOUND', 'no such file');
    await sendFile(ctx.req, ctx.res, target, {download: ctx.url.searchParams.get('download') === '1'});
  }),
  route('POST', `projects/${P}/approvals`, async (ctx, id) => {
    const {kind, revision, hash, by, confirm} = await body(ctx, {kind: 'string', revision: 'integer', hash: 'string', 'by?': 'string', confirm: 'boolean'});
    if (confirm !== true) fail('BAD_REQUEST', 'tick the confirmation to approve');
    if (!['preview', 'final'].includes(kind)) fail('BAD_REQUEST', 'kind must be preview or final');
    const project = ctx.engine.getProject(id);
    if (project.revision !== revision || project.hash !== hash) fail('STALE_APPROVAL', 'the project changed; review the current revision');
    if (!ctx.engine.listJobs(id).some((j) => j.state === 'done' && j.quality === kind && j.hash === hash)) fail('NOTHING_TO_APPROVE', `render a ${kind} of this revision and watch it first`);
    // Hosted approvals carry the signed-in identity, never a name sent by the client.
    ctx.engine.approve(id, {revision, kind, by: ctx.hosted ? String(ctx.user.userId) : by});
    return view(ctx, id);
  }),
  route('GET', `projects/${P}/export/(captions\\.srt|captions\\.vtt|transcript\\.txt|credits\\.txt|manifest\\.json)`, async (ctx, id, file) => {
    const wanted = ctx.url.searchParams.get('revision');
    const project = ctx.engine.getProject(id, wanted ? Number(wanted) : undefined);
    const filename = `${project.id}-r${project.revision}-${file}`;
    if (file === 'manifest.json') {
      const {id: projectId, name, revision, hash, schemaVersion, approvals} = project;
      return sendText(ctx.res, 'application/json', JSON.stringify({projectId, name, revision, hash, schemaVersion, approvals, document: publicDoc(project.doc)}, null, 2) + '\n', filename);
    }
    if (file === 'credits.txt') return sendText(ctx.res, 'text/plain; charset=utf-8', await credits(ctx.modules, project.doc), filename);
    const cues = exportCues(project.doc);
    if (!cues.length) fail('NOT_FOUND', 'this revision has no caption text');
    const format = {'captions.srt': toSrt, 'captions.vtt': toVtt, 'transcript.txt': toTranscriptText}[file];
    return sendText(ctx.res, 'text/plain; charset=utf-8', format(cues), filename);
  }),
];

export const handleApi = async (ctx) => {
  const matching = ROUTES.filter((r) => r.pattern.test(ctx.url.pathname));
  const found = matching.find((r) => r.method === (ctx.req.method === 'HEAD' ? 'GET' : ctx.req.method));
  if (!found) return matching.length ? sendJson(ctx.res, 405, {error: {code: 'METHOD_NOT_ALLOWED', message: 'method not allowed'}}) : fail('NOT_FOUND', 'no such endpoint');
  // The engine validates project and job ids and file names before any of them touches the disk.
  const params = found.pattern.exec(ctx.url.pathname).slice(1);
  const result = await found.handler(ctx, ...params);
  if (!ctx.res.headersSent) sendJson(ctx.res, 200, result);
};
