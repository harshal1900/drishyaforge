// Routes for outside voice, music, stock, picture and video services. Everything goes through engine/providers,
// which enforces consent, the estimate, the limits and the billing hook. See docs/PROVIDERS.md.
import path from 'node:path';
import {createMediaService, projectMedia} from '../engine/providers/index.mjs';
import {fail} from './http.mjs';

const GENERATE = {'kind': 'string', 'prompt?': 'string', 'provider?': 'string', 'seconds?': 'number', 'aspect?': 'string', 'instrumental?': 'boolean', 'loop?': 'boolean', 'voice?': 'string', 'delivery?': 'string', 'speed?': 'number'};

export const providerRoutes = ({route, body, P, create = createMediaService}) => {
  /** A hosted service keeps each tenant's record apart and must supply `billingFor(user)`, the customer's hook. */
  const service = (ctx, id) => {
    if (!ctx.hosted) return create({env: ctx.env});
    if (typeof ctx.billingFor !== 'function') fail('NOT_ENTITLED', 'outside media services are not offered on this service');
    const billing = ctx.billingFor(ctx.user);
    if (typeof billing?.reserve !== 'function') fail('NOT_ENTITLED', 'your plan does not include outside media services');
    // The local limit of a hosted customer is a monthly one unless the operator says otherwise.
    return create({env: {DRISHYAFORGE_MEDIA_BUDGET_PERIOD: 'month', ...ctx.env}, billing, dir: path.join(path.dirname(ctx.engine.projectDir(id)), '.providers')});
  };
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
    route('POST', `projects/${P}/generate/estimate`, async (ctx, id) => on(ctx, id).estimate(await body(ctx, GENERATE))),
    route('POST', `projects/${P}/generate`, async (ctx, id) => {
      const {consent, maxUsd, ...request} = await body(ctx, {...GENERATE, 'consent?': 'boolean', 'maxUsd?': 'number'});
      return on(ctx, id).generate(request, {consent, maxUsd});
    }),
    route('POST', `projects/${P}/transcribe/estimate`, async (ctx, id) => on(ctx, id).transcriptionEstimate((await body(ctx, {assetId: 'string'})).assetId)),
    route('POST', `projects/${P}/transcribe`, async (ctx, id) => {
      const {assetId, ...options} = await body(ctx, {assetId: 'string', 'language?': 'string', 'consent?': 'boolean', 'maxUsd?': 'number'});
      return on(ctx, id).transcribe(assetId, options);
    }),
    // A POST because a finished job is imported into the project.
    route('POST', `projects/${P}/generate/jobs/${P}`, async (ctx, id, jobId) => {
      const {consent} = await body(ctx, {'consent?': 'boolean'});
      return on(ctx, id).job(jobId, {consent});
    }),
  ];
};
