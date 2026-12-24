// Routes for outside voice, music, stock, picture and video services. Everything goes through engine/providers,
// which enforces consent, the estimate, the limits and the billing hook. See docs/PROVIDERS.md.
import path from 'node:path';
import {creditQuote} from '../engine/costs.mjs';
import {createMediaService, projectMedia} from '../engine/providers/index.mjs';
import {fail} from './http.mjs';

const GENERATE = {'kind': 'string', 'prompt?': 'string', 'provider?': 'string', 'seconds?': 'number', 'aspect?': 'string', 'instrumental?': 'boolean', 'loop?': 'boolean', 'voice?': 'string', 'delivery?': 'string', 'speed?': 'number', 'assetId?': 'string', 'target?': 'object'};

/** A hosted service keeps each tenant's record apart and must supply `billingFor(user)`, the customer's hook. */
const serviceFor = (ctx, id, create = createMediaService) => {
  if (!ctx.hosted) return create({env: ctx.env});
  if (typeof ctx.billingFor !== 'function') fail('NOT_ENTITLED', 'outside media services are not offered on this service');
  const billing = ctx.billingFor(ctx.user);
  if (typeof billing?.reserve !== 'function') fail('NOT_ENTITLED', 'your plan does not include outside media services');
  // The local limit of a hosted customer is a monthly one unless the operator says otherwise.
  return create({env: {DRISHYAFORGE_MEDIA_BUDGET_PERIOD: 'month', ...ctx.env}, billing, dir: path.join(path.dirname(ctx.engine.projectDir(id)), '.providers')});
};

/**
 * The most this request may charge. A caller who may not see provider costs accepts credits, and is refused an amount
 * in money: trying amounts until one is accepted would give the price away.
 */
const accepted = async (ctx, {maxUsd, maxCredits}, estimate) => {
  if (!ctx.costsHidden) return maxUsd;
  if (maxUsd !== undefined) fail('BAD_REQUEST', 'accept an amount of credits with maxCredits');
  const found = await estimate();
  const credits = await creditQuote(ctx.credits, ctx.user.tenantId, found);
  if (credits === null) fail('NOT_ENTITLED', 'the credits for this cannot be quoted, so it is not run');
  if (credits > 0 && !(maxCredits >= credits)) fail('APPROVAL_REQUIRED', `this needs ${credits} credits; accept it by passing maxCredits of at least that amount`);
  return found.estimatedUsd;
};

/** Adds the quote for a caller who sees credits; the money itself is removed from the answer on its way out. */
const quoted = async (ctx, found) => (ctx.costsHidden ? {...found, estimatedCredits: await creditQuote(ctx.credits, ctx.user.tenantId, found)} : found);

/** A person's consent to outside voices for one render, as the worker reads it. */
export const renderConsent = async (ctx, id, {mediaConsent, maxMediaUsd, maxMediaCredits}) => {
  if (mediaConsent !== true) return undefined;
  const maxUsd = await accepted(ctx, {maxUsd: maxMediaUsd, maxCredits: maxMediaCredits}, () => projectMedia(serviceFor(ctx, id), ctx.engine, id).estimate({kind: 'narration'}));
  // A hosted customer's render must be charged to them: the worker refuses outside voices without their billing hook.
  return {consent: true, maxUsd: maxUsd ?? 0, ...(ctx.hosted ? {billed: true} : {})};
};

export const providerRoutes = ({route, body, P, create = createMediaService}) => {
  const service = (ctx, id) => serviceFor(ctx, id, create);
  const on = (ctx, id) => projectMedia(service(ctx, id), ctx.engine, id);

  return [
    route('GET', 'providers', (ctx) => {
      if (ctx.hosted) fail('NOT_FOUND', 'ask for the providers of one project');
      return create({env: ctx.env}).status();
    }),
    route('GET', `projects/${P}/providers`, (ctx, id) => service(ctx, id).status()),
    route('POST', `projects/${P}/media/search`, async (ctx, id) => {
      const {query, ...options} = await body(ctx, {query: 'string', 'provider?': 'string', 'kind?': 'string', 'limit?': 'integer', 'consent?': 'boolean'});
      ctx.engine.getProject(id);
      return service(ctx, id).search(query, options);
    }),
    route('GET', `projects/${P}/media/thumbnail`, async (ctx, id) => {
      ctx.engine.getProject(id);
      const {data, type} = await service(ctx, id).thumbnail(ctx.url.searchParams.get('ref'), {signal: AbortSignal.timeout(20_000)});
      ctx.res.writeHead(200, {'Content-Type': type, 'Content-Length': data.length, 'Cache-Control': 'private, max-age=3600'});
      ctx.res.end(data);
    }),
    route('POST', `projects/${P}/media`, async (ctx, id) => {
      const {ref, consent} = await body(ctx, {ref: 'string', 'consent?': 'boolean'});
      return on(ctx, id).add(ref, {consent});
    }),
    route('POST', `projects/${P}/generate/estimate`, async (ctx, id) => quoted(ctx, await on(ctx, id).estimate(await body(ctx, GENERATE)))),
    route('POST', `projects/${P}/generate`, async (ctx, id) => {
      const {consent, maxUsd, maxCredits, ...request} = await body(ctx, {...GENERATE, 'consent?': 'boolean', 'maxUsd?': 'number', 'maxCredits?': 'number'});
      const limit = await accepted(ctx, {maxUsd, maxCredits}, () => on(ctx, id).estimate(request));
      return on(ctx, id).generate(request, {consent, maxUsd: limit});
    }),
    route('POST', `projects/${P}/transcribe/estimate`, async (ctx, id) => quoted(ctx, await on(ctx, id).transcriptionEstimate((await body(ctx, {assetId: 'string'})).assetId))),
    route('POST', `projects/${P}/transcribe`, async (ctx, id) => {
      const {assetId, maxUsd, maxCredits, ...options} = await body(ctx, {assetId: 'string', 'language?': 'string', 'consent?': 'boolean', 'maxUsd?': 'number', 'maxCredits?': 'number'});
      const limit = await accepted(ctx, {maxUsd, maxCredits}, async () => on(ctx, id).transcriptionEstimate(assetId));
      return on(ctx, id).transcribe(assetId, {...options, maxUsd: limit});
    }),
    route('GET', `projects/${P}/generate/jobs`, (ctx, id) => on(ctx, id).jobs()),
    route('POST', `projects/${P}/generate/jobs/${P}/cancel`, async (ctx, id, jobId) => {
      const {consent} = await body(ctx, {'consent?': 'boolean'});
      return on(ctx, id).cancel(jobId, {consent});
    }),
    // A POST because a finished job is imported into the project.
    route('POST', `projects/${P}/generate/jobs/${P}`, async (ctx, id, jobId) => {
      const {consent} = await body(ctx, {'consent?': 'boolean'});
      return on(ctx, id).job(jobId, {consent});
    }),
  ];
};
