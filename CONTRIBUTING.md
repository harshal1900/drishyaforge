# Contributing

1. Open an issue describing the change.
2. `npm ci` and `npm ci --ignore-scripts --prefix mcp`, then `npm run typecheck` and `npm test`.
3. If you change rendering, run `npm run video -- examples/solar-system` and look at the frames.

Keep new code topic-neutral: content belongs in episode folders. Do not add dependencies with licences that restrict use without saying so in `THIRD_PARTY_NOTICES.md`. Contributions are accepted under the MIT licence.
