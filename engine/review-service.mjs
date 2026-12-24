// Connects the review's sampler and analyser for the CLI, REST and MCP, under the rules of every other paid
// service: the person's switch in the environment, consent for this request, an accepted price, the local
// limits (the media budget and the model caps of the planner) and the billing hook. Nothing is sent before all pass.
import path from 'node:path';
import {ws} from '../scripts/lib/workspace.mjs';
import {routerFromEnv, stateFromEnv} from './brain/index.mjs';
import {budgetFromEnv, limitsFromEnv as brainLimits, providerFromEnv} from './brain/providers.mjs';
import {memoryState, reserve} from './brain/state.mjs';
import {ffmpegSampler, modelAnalyser, reviewCost, reviewTokens} from './editorial-review.mjs';
import {hasBillingHook, ledgerDirFromEnv, limitsFromEnv, openLedger, requireConsent, spend} from './providers/budget.mjs';
import {EngineError} from './schema.mjs';
import {recordUsage} from './usage.mjs';

/**
 * `consent` and `maxUsd` are this request's. Returns {sampler(file), analyser, consent, signal} for reviewRender or
 * analyseFootage. `provider`, `run` (FFmpeg), `billing` and `ledgerDir` are for tests and embedding applications.
 */
export const connectReview = ({env = process.env, projectDir, consent, maxUsd, audio = false, provider, run, billing, ledgerDir}) => {
  provider ??= providerFromEnv(env);
  if (!provider) {
    throw new EngineError('UNAVAILABLE', 'no review model is configured; set DRISHYAFORGE_BRAIN_PROVIDER, DRISHYAFORGE_BRAIN_MODEL (one that reads pictures) and its consent, or leave out analysis for the local checks');
  }
  if (provider.remote) {
    if (consent !== true) throw new EngineError('CONSENT_REQUIRED', 'confirm that picture samples, and sound samples if asked for, may be sent to the provider');
    requireConsent(env, 'picture and sound samples');
  }
  // The DRISHYAFORGE_BRAIN_* caps, and a router config's budget, hold for a review as they do for planning.
  const model = brainLimits(env);
  const routed = provider.remote && env.DRISHYAFORGE_BRAIN_CONFIG ? routerFromEnv(env) : undefined;
  const daily = {...routed?.limits};
  for (const [k, v] of Object.entries(budgetFromEnv(env))) daily[k] = Math.min(v, daily[k] ?? Infinity);
  const perRequest = Math.min(model.maxCostUsd, routed?.requestCapUsd ?? Infinity);
  const state = routed?.state ?? (Object.keys(daily).length ? stateFromEnv(env) : memoryState());
  const project = path.basename(projectDir);
  if (provider.remote && (routed?.requireReservation || env.DRISHYAFORGE_BRAIN_REQUIRE_RESERVATION === 'yes') && !hasBillingHook(billing)) {
    throw new EngineError('BRAIN_CREDITS', 'a credit reservation is required, and no billing hook is connected');
  }
  const analyser = modelAnalyser(provider, {maxOutputTokens: Math.min(2000, model.maxOutputTokens)});
  const account = {ledger: openLedger(ledgerDir ?? ledgerDirFromEnv(env) ?? ws('providers')), limits: limitsFromEnv(env), billing, env};
  const signal = AbortSignal.timeout(model.timeoutMs);
  return {
    consent: {frames: consent === true, text: consent === true, audio: consent === true && audio === true, maxUsd},
    signal,
    sampler: (file) => ffmpegSampler({file, workDir: path.join(projectDir, 'cache', 'review'), run}),
    analyser: {
      ...analyser,
      async analyse(input) {
        if (reviewTokens(input) > model.maxInputTokens) throw new EngineError('BRAIN_BUDGET', 'these samples are over the configured input token cap');
        const usd = analyser.remote ? reviewCost(analyser, input) : 0;
        if (usd > perRequest) throw new EngineError('BRAIN_BUDGET', `this review could cost ${usd.toFixed(4)} USD, over the per-request cap of ${perRequest} USD`);
        const held = reserve(state, {usd, key: project, limits: daily});
        const count = (costUsd) => recordUsage(projectDir, {kind: 'review', provider: provider.id, model: provider.model('review'), estimatedUsd: usd, costUsd});
        let made;
        try {
          made = await spend(account, {provider: provider.id, kind: 'review', usd, project}, async () => {
            try { return await analyser.analyse(input); } catch (error) {
              if (error.billed === false) error.billable = false;
              throw error;
            }
          });
        } catch (error) {
          // `spent` is set only when the call was made and may be charged; otherwise the day gets its hold back.
          held.settle(error.spent ? usd : 0);
          if (error.spent && analyser.remote) count(undefined);
          throw error;
        }
        held.settle(made.costUsd >= 0 && Number.isFinite(made.costUsd) ? made.costUsd : usd);
        if (analyser.remote) count(made.costUsd);
        return made;
      },
    },
  };
};
