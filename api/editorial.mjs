// Editorial planning and intake over HTTP. Planners only propose; a change is saved through the edits route.
// Storyboard approval here is the signed-in person's, like the render approval.
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {tempPrefix} from '../engine/owner.mjs';
import {editorContext} from '../engine/brain/editor.mjs';
import {fail, readJsonBody, uploadName} from './http.mjs';

const LIMIT = 20000;
const text = (value, name, max = LIMIT) => { if (value !== undefined && value.length > max) fail('BAD_REQUEST', `"${name}" is limited to ${max} characters`); };

const OUTSIDE = {'analyse?': 'boolean', 'consent?': 'boolean', 'maxUsd?': 'number'};

export const editorialRoutes = ({route, body, P, shape, proposal}) => {
  /** A planner's answer with what its operations would change, in the form every other proposal takes. */
  const shown = (ctx, id, result) => (result.ops?.length ? {...result, ...proposal(ctx, id, result.ops), baseRevision: result.baseRevision} : result);

  /** Hosted: allowed only to a quarantine administrator, and every attempt is logged. */
  const administered = async (ctx, action, projectId, entry, work) => {
    if (!ctx.hosted) return work();
    const event = {action, tenant: ctx.user.tenantId, subject: ctx.user.userId, projectId, entry};
    if (!ctx.quarantineAdmin) {
      ctx.audit({...event, outcome: 'denied'});
      fail('FORBIDDEN', 'quarantined files are managed by an administrator of this service');
    }
    let result;
    try { result = await work(); } catch (error) {
      ctx.audit({...event, outcome: 'error', reason: error.code ?? 'INTERNAL'});
      throw error;
    }
    ctx.audit({...event, outcome: 'ok'});
    return result;
  };

  return [
    route('POST', `projects/${P}/asset-plan`, async (ctx, id) => {
      const {needs, intent} = await body(ctx, {needs: 'array', 'intent?': 'object'});
      return ctx.engine.planAssets(id, needs, {intent});
    }),
    route('POST', `projects/${P}/sound`, async (ctx, id) => ctx.engine.findSound(id, await body(ctx, {mood: 'string', 'type?': 'string', 'minSeconds?': 'number'}))),
    route('GET', 'catalog', (ctx) => ctx.engine.searchCatalog(ctx.url.searchParams.get('q') ?? '', {kind: ctx.url.searchParams.get('kind') ?? undefined})),
    route('POST', `projects/${P}/catalog`, async (ctx, id) => {
      const {asset, project, reused} = await ctx.engine.addFromCatalog(id, (await body(ctx, {key: 'string'})).key);
      const {file, ...shown} = asset;
      return {asset: shown, revision: project.revision, reused};
    }),
    // Refused files are for whoever runs the installation: in hosted mode an account the server names, and no other.
    route('GET', `projects/${P}/quarantine`, (ctx, id) => administered(ctx, 'quarantine_list', id, undefined, () => ctx.engine.listQuarantine(id))),
    route('GET', `projects/${P}/quarantine/${P}`, (ctx, id, entry) => administered(ctx, 'quarantine_inspect', id, entry, () => ctx.engine.inspectQuarantine(id, entry))),
    route('POST', `projects/${P}/quarantine/purge`, async (ctx, id) => {
      const {entry, confirm} = await body(ctx, {'entry?': 'string', confirm: 'boolean'});
      return administered(ctx, 'quarantine_purge', id, entry, () => {
        if (confirm !== true) fail('BAD_REQUEST', 'confirm that the files are to be deleted');
        return ctx.engine.purgeQuarantine(id, {entry, by: String(ctx.user.userId)});
      });
    }),
    route('GET', `projects/${P}/deliverable`, (ctx, id) => ctx.engine.deliverableReport(id, {use: ctx.url.searchParams.get('use') ?? undefined, modify: ctx.url.searchParams.get('modify') !== '0'})),
    route('POST', `projects/${P}/assets/${P}/confirmations`, async (ctx, id, assetId) => {
      const input = await body(ctx, {use: 'string', accepts: 'array', note: 'string', 'permission?': 'string', 'by?': 'string', confirm: 'boolean'});
      text(input.note, 'note', 500);
      text(input.permission, 'permission', 500);
      // "rig:..." and "voice:..." arrive percent-encoded from clients that encode each path part.
      let target;
      try { target = decodeURIComponent(assetId); } catch { fail('BAD_REQUEST', 'the asset id is not valid'); }
      return ctx.engine.confirmAssetRights(id, target, {...input, by: ctx.hosted ? String(ctx.user.userId) : input.by});
    }),
    route('GET', `projects/${P}/voice-consents`, (ctx, id) => ctx.engine.listVoiceConsents(id)),
    route('POST', `projects/${P}/voice-consents`, async (ctx, id) => {
      const input = await body(ctx, {voice: 'string', 'speaker?': 'string', 'note?': 'string', 'uses?': 'array', 'expiresAt?': 'string', 'revoke?': 'boolean', 'by?': 'string', confirm: 'boolean'});
      text(input.note, 'note', 500);
      text(input.speaker, 'speaker', 200);
      return ctx.engine.recordVoiceConsent(id, {...input, by: ctx.hosted ? String(ctx.user.userId) : input.by});
    }),
    route('GET', `projects/${P}/voice-plan`, (ctx, id) => ctx.engine.voicePlan(id)),
    route('POST', `projects/${P}/rigs`, async (ctx, id) => {
      const {rig, replace} = await body(ctx, {rig: 'string', 'replace?': 'boolean'});
      return shown(ctx, id, await ctx.engine.importRig(id, rig, {replace}));
    }),
    route('POST', `projects/${P}/mouth-cues`, async (ctx, id) => shown(ctx, id, await ctx.engine.proposeMouthCues(id, (await body(ctx, {timings: 'object'})).timings))),
    route('POST', `projects/${P}/align`, async (ctx, id) => {
      const {lineId, timings} = await body(ctx, {lineId: 'string', timings: 'string'});
      return ctx.engine.alignLine(id, lineId, timings);
    }),
    // Listening runs programs on this machine, so a hosted service does not offer it.
    ...[['transcribe-local', {assetId: 'string', 'language?': 'string'}, (engine, id, i) => engine.transcribeLocal(id, i.assetId, {language: i.language})],
      ['align-local', {lineId: 'string'}, (engine, id, i) => engine.alignLocal(id, i.lineId)],
      ['beats', {assetId: 'string'}, (engine, id, i) => engine.detectBeats(id, i.assetId)],
      ['subjects', {assetId: 'string', 'from?': 'number', 'to?': 'number', 'rate?': 'number'}, (engine, id, i) => engine.detectSubjects(id, i)],
    ].map(([name, fields, call]) => route('POST', `projects/${P}/${name}`, async (ctx, id) => {
      if (ctx.hosted) fail('NOT_ENTITLED', 'local analysis of media is not offered on this service');
      return shown(ctx, id, await call(ctx.engine, id, await body(ctx, fields)));
    })),
    route('POST', `projects/${P}/beat-edits`, async (ctx, id) => shown(ctx, id, await ctx.engine.proposeBeatEdits(id, await body(ctx, {trackId: 'string', 'maxShift?': 'number', 'minGap?': 'number'})))),
    route('POST', `projects/${P}/music-cue`, async (ctx, id) => shown(ctx, id, await ctx.engine.cueMusic(id, await body(ctx, {trackId: 'string', 'cueSeconds?': 'number', 'atSeconds?': 'number', 'sceneId?': 'string'})))),
    route('POST', `projects/${P}/compose`, async (ctx, id) => shown(ctx, id, await ctx.engine.proposeComposition(id, await body(ctx, {'formats?': 'array', 'sceneId?': 'string', 'replace?': 'boolean'})))),
    route('POST', `projects/${P}/framing`, async (ctx, id) => {
      const input = await body(ctx, {sceneId: 'string', layerId: 'string', 'subjects?': 'array', 'detect?': 'boolean', 'motion?': 'array', 'analyse?': 'boolean', 'smoothing?': 'number', 'rate?': 'number'});
      // Like sound analysis, measuring motion runs a program on the operator's machine.
      if (ctx.hosted && input.analyse) fail('NOT_ENTITLED', 'motion analysis is not offered on this service; supply the motion');
      if (ctx.hosted && input.detect) fail('NOT_ENTITLED', 'subject detection is not offered on this service; supply the boxes');
      return shown(ctx, id, await ctx.engine.proposeFraming(id, input));
    }),
    route('GET', `projects/${P}/assets/${P}/timemap`, (ctx, id, assetId) => ctx.engine.getSourceTimeMap(id, assetId)),
    route('GET', `projects/${P}/storyboard`, (ctx, id) => ctx.engine.getStoryboard(id)),
    route('POST', `projects/${P}/storyboard`, async (ctx, id) => {
      const input = await body(ctx, {'script?': 'string', 'topic?': 'string', 'assetIds?': 'array', 'replace?': 'boolean', 'genre?': 'string', 'style?': 'string', 'formats?': 'array', 'targetSeconds?': 'number', 'narration?': 'string'});
      text(input.script, 'script');
      return shown(ctx, id, await ctx.engine.planStoryboard(id, input));
    }),
    route('POST', `projects/${P}/storyboard/approvals`, async (ctx, id) => {
      const {hash, by, confirm} = await body(ctx, {hash: 'string', 'by?': 'string', confirm: 'boolean'});
      return ctx.engine.approveStoryboard(id, {hash, confirm, by: ctx.hosted ? String(ctx.user.userId) : by});
    }),
    route('GET', `projects/${P}/continuity`, (ctx, id) => ctx.engine.continuityCheck(id)),
    route('POST', `projects/${P}/research`, async (ctx, id) => {
      const input = await body(ctx, {'sources?': 'array', 'claims?': 'array', 'script?': 'string', 'fetch?': 'boolean', 'consent?': 'boolean'});
      text(input.script, 'script');
      if (input.fetch && ctx.hosted) fail('NOT_ENTITLED', 'fetching sources is not offered on this service');
      return shown(ctx, id, await ctx.engine.checkResearch(id, input));
    }),
    route('POST', `projects/${P}/research/discover`, async (ctx, id) => {
      const input = await body(ctx, {'queries?': 'array', 'claims?': 'array', 'script?': 'string', 'sources?': 'array', 'language?': 'string', 'limit?': 'integer', 'consent?': 'boolean'});
      text(input.script, 'script');
      if (ctx.hosted) fail('NOT_ENTITLED', 'searching for sources is not offered on this service');
      return ctx.engine.discoverResearch(id, input);
    }),
    route('POST', `projects/${P}/broll`, async (ctx, id) => shown(ctx, id, await ctx.engine.planBroll(id, await body(ctx, {'intent?': 'object', 'perMoment?': 'integer'})))),
    route('POST', `projects/${P}/revise`, async (ctx, id) => {
      const {request, target, context, consent} = await body(ctx, {request: 'string', 'target?': 'object', 'context?': 'object', 'consent?': 'boolean'});
      if (!request.trim() || request.length > 4000) fail('BAD_REQUEST', 'describe the change in 1 to 4000 characters');
      // A model is asked only with consent, and never at a hosted operator's unmetered expense.
      const offline = ctx.hosted || consent !== true;
      const result = await ctx.engine.proposeRevision(id, {request: request.trim(), target, context: editorContext(context), ...(offline ? {provider: 'offline'} : {})});
      return shown(ctx, id, result);
    }),
    route('POST', `projects/${P}/variants`, async (ctx, id) => {
      const input = await body(ctx, {variant: 'string', 'script?': 'string', 'assetIds?': 'array', 'template?': 'string', 'voice?': 'string', 'bpm?': 'number', 'replace?': 'boolean', 'motion?': 'object'});
      text(input.script, 'script');
      return shown(ctx, id, await ctx.engine.planVariant(id, input));
    }),
    route('POST', `projects/${P}/motion`, async (ctx, id) => {
      const input = await body(ctx, {sceneId: 'string', 'layerId?': 'string', 'intent?': 'string', 'description?': 'string', 'seconds?': 'number', 'aspect?': 'string'});
      text(input.description, 'description', 500);
      return shown(ctx, id, await ctx.engine.planMotion(id, input));
    }),
    route('POST', `projects/${P}/review`, async (ctx, id) => {
      const input = await body(ctx, {'jobId?': 'string', 'sceneIds?': 'array', 'round?': 'integer', ...OUTSIDE, 'audio?': 'boolean'});
      if (input.analyse && ctx.hosted) fail('NOT_ENTITLED', 'looking at samples with a model is not offered on this service');
      return ctx.engine.reviewRender(id, input);
    }),
    route('GET', `projects/${P}/assets/${P}/footage`, (ctx, id, assetId) => ctx.engine.analyseFootage(id, assetId)),
    // A POST because it can spend money and send samples.
    route('POST', `projects/${P}/assets/${P}/footage`, async (ctx, id, assetId) => {
      const input = await body(ctx, OUTSIDE);
      if (input.analyse && ctx.hosted) fail('NOT_ENTITLED', 'looking at samples with a model is not offered on this service');
      return ctx.engine.analyseFootage(id, assetId, input);
    }),
    route('POST', `projects/${P}/slides`, async (ctx, id) => {
      // A presentation arrives as bytes in the body (base64), never as a path on this server.
      const {outline, slides, file, images} = await body(ctx, {'outline?': 'string', 'slides?': 'array', 'file?': 'object', 'images?': 'array'});
      if (!file) return shown(ctx, id, await ctx.engine.planSlides(id, {outline, slides, images}));
      if (outline !== undefined || slides) fail('BAD_REQUEST', 'give one of: a file, an outline or slides');
      shape(file, {name: 'string', data: 'string'});
      const extension = file.name.toLowerCase().match(/\.(pptx|pptm|ppsx|potx|ppt|pps|odp|key|pdf|txt|md)$/)?.[0];
      if (!extension) fail('BAD_SOURCE', 'send a .pptx, .ppt, .odp, .key, .pdf, .txt or .md file');
      // These are converted by a program on the operator's machine.
      if (ctx.hosted && /(ppt|pps|odp|key)$/.test(extension)) fail('NOT_ENTITLED', 'this format is not converted on this service; send PPTX or PDF');
      const folder = await mkdtemp(tempPrefix('slides'));
      try {
        const target = path.join(folder, ['.pdf', '.txt', '.md'].includes(extension) ? uploadName(file.name) : `deck${extension}`);
        await writeFile(target, Buffer.from(file.data, 'base64'), {flag: 'wx', mode: 0o600});
        return shown(ctx, id, await ctx.engine.planSlides(id, {file: target, images}));
      } finally {
        await rm(folder, {recursive: true, force: true});
      }
    }),
    route('POST', 'capture', async (ctx) => ctx.engine.planCapture(await readJsonBody(ctx.req))),
    route('POST', `projects/${P}/capture/run`, async (ctx, id) => {
      if (ctx.hosted) fail('NOT_ENTITLED', 'capturing pages is not offered on this service');
      return shown(ctx, id, await ctx.engine.runCapture(id, await body(ctx, {url: 'string', scenarios: 'array'}), {agent: true, signal: AbortSignal.timeout(600_000)}));
    }),
    route('POST', `projects/${P}/capture`, async (ctx, id) => shown(ctx, id, await ctx.engine.planFromCapture(id, await body(ctx, {manifest: 'object', 'assets?': 'object', 'captions?': 'array'})))),
  ];
};
