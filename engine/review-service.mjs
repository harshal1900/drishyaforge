// Connects the review's sampler and analyser for the CLI, REST and MCP, under the rules of every other paid
// service: the person's switch in the environment, consent for this request, an accepted price, the local
// limits and the billing hook. Nothing is extracted or sent before all of them pass.
import path from 'node:path';
import {ws} from '../scripts/lib/workspace.mjs';
import {limitsFromEnv as brainLimits, providerFromEnv} from './brain/providers.mjs';
import {ffmpegSampler, modelAnalyser, reviewCost} from './editorial-review.mjs';
import {ledgerDirFromEnv, limitsFromEnv, openLedger, requireConsent, spend} from './providers/budget.mjs';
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
  const analyser = modelAnalyser(provider);
  const account = {ledger: openLedger(ledgerDir ?? ledgerDirFromEnv(env) ?? ws('providers')), limits: limitsFromEnv(env), billing, env};
  const signal = AbortSignal.timeout(brainLimits(env).timeoutMs);
  return {
    consent: {frames: consent === true, text: consent === true, audio: consent === true && audio === true, maxUsd},
    signal,
    sampler: (file) => ffmpegSampler({file, workDir: path.join(projectDir, 'cache', 'review'), run}),
    analyser: {
      ...analyser,
      async analyse(input) {
        const usd = analyser.remote ? reviewCost(analyser, input) : 0;
        const made = await spend(account, {provider: provider.id, kind: 'review', usd}, async () => {
          try { return await analyser.analyse(input); } catch (error) {
            if (error.billed === false) error.billable = false;
            throw error;
          }
        });
        if (analyser.remote) recordUsage(projectDir, {kind: 'review', provider: provider.id, model: provider.model('review'), estimatedUsd: usd, costUsd: made.costUsd});
        return made;
      },
    },
  };
};
