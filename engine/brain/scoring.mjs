// How usable models are compared. Every input is visible: the configured tier, the price estimate for this request,
// declared or observed speed, the observed success rate and the optional capabilities asked for.
// Quality floors and budgets are applied before this and are never traded against a score.

export const WEIGHT_NAMES = ['quality', 'cost', 'latency', 'reliability', 'fit'];
export const OBJECTIVES = {
  economy: {quality: 0.05, cost: 0.6, latency: 0.05, reliability: 0.25, fit: 0.05},
  balanced: {quality: 0.35, cost: 0.35, latency: 0.05, reliability: 0.2, fit: 0.05},
  quality: {quality: 0.6, cost: 0.05, latency: 0.05, reliability: 0.25, fit: 0.05},
};
const DECLARED_SPEED = {fast: 0.8, standard: 0.5, slow: 0.2};
const MIN_SAMPLES = 3;
const UNRELIABLE = {calls: 10, rate: 0.5};

/** Smoothed success rate: a model with no record counts as 0.8, not as perfect or hopeless. */
export const successRate = (stats) => ((stats?.ok ?? 0) + 4) / ((stats?.calls ?? 0) + 5);

/** A model that has mostly failed over a fair number of calls goes last, whatever its price. */
export const unreliable = (stats) => !!stats && stats.calls >= UNRELIABLE.calls && stats.ok / stats.calls < UNRELIABLE.rate;

/**
 * Scores the candidates of one request: [{quality, latency, estimateUsd, capabilities, stats}].
 * Cost is the price per successful answer, ranked among the candidates (cheapest 1, dearest 0), so that one very
 * expensive model cannot make all the others look equally cheap.
 */
export const scoreCandidates = (candidates, {weights, prefer = []}) => {
  const expected = candidates.map((c) => c.estimateUsd / successRate(c.stats));
  const levels = [...new Set(expected)].sort((a, b) => a - b);
  return candidates.map((c, i) => {
    const observed = c.stats && c.stats.calls >= MIN_SAMPLES && c.stats.latencyMs !== null;
    const parts = {
      quality: c.quality / 5,
      cost: levels.length < 2 ? 1 : 1 - levels.indexOf(expected[i]) / (levels.length - 1),
      latency: observed ? 1 / (1 + c.stats.latencyMs / 10_000) : DECLARED_SPEED[c.latency],
      reliability: successRate(c.stats),
      fit: prefer.length ? prefer.filter((p) => c.capabilities.includes(p)).length / prefer.length : 1,
    };
    return {score: WEIGHT_NAMES.reduce((sum, name) => sum + (weights[name] ?? 0) * parts[name], 0), parts, expectedUsd: expected[i]};
  });
};
