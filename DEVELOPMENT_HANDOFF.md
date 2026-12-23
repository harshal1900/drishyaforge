# DrishyaForge development handoff

Public engine: `https://github.com/harshal1900/drishyaforge`. Primary checkout: `/Users/harshal/Documents/drishyaforge` on `main`, clean after `b232d00`. Private Studio (`~/Documents/drishyaforge-studio`), acceptance clone, `gh-pages` and personal folders are untouched.

## Current state

- Public main `b232d0004345b17250fc8ae04223a7d1cf47da88` verified against GitHub; ordinary `git push origin main` succeeded.
- Phase 1 integration (`fba55be`, `b232d00`) delivered six plugin/extension packages, versioned parity registry, deterministic packaging tooling, cloud acceptance scaffolding, installation/submission docs and lightweight CI. `.github/workflows/ci.yml` now runs lightweight checks on push/PR; heavy media acceptance is `workflow_dispatch` with `run_media_acceptance`.
- Wave 0 shared contracts (`engine/contracts.mjs` `1.1.0`) and additive schema 1 validation are committed on main; `npm run typecheck` and `npm test` (242 tests, 1 skipped MCP SDK test) pass.
- `docs/ENGINE_COMPLETION_MATRIX.md` is the authoritative per-ID status table. All runtime media/provider checks remain NOT RUN; acceptance has not started.

## Shared contract and ownership

- Lead owns `engine/schema.mjs`, `engine/contracts.mjs`, `engine/ops.mjs`, `engine/index.mjs`, `package.json`, `docs/ENGINE_COMPLETION_MATRIX.md` and `DEVELOPMENT_HANDOFF.md`.
- `engine/contracts.mjs` provides `migrateDocument` (additive defaults for cast, sets, continuity, storyboard, research, timing, audio.tracks, camera, actions, mouthCues), `negotiate` (capability negotiation), `approvalBinding`/`approvalMatches` (revision/output/hash-bound human approval), `dependencyKey` (stable cache keys), `CAPABILITY_GROUPS` and `ALL_IDS`.
- `engine/schema.mjs` validates all additive fields as optional; schema 1 documents load unchanged. Unknown cast ids, unordered mouth cues and invalid camera/action/track fields fail with actionable paths.
- Workstreams use isolated worktrees under `/Users/harshal/Documents/drishyaforge-worktrees/` and report evidence files without editing lead-owned files.

## Verification commands (lightweight only)

```bash
npm run typecheck
npm test
node integrations/tooling/validate-packages.mjs
node --test integrations/tooling/test-packages.test.mjs
node integrations/tooling/package-plugins.mjs
node tools/guard.mjs pre-commit
bash integrations/cloud/scripts/df-cloud-setup.sh --check-only
bash integrations/cloud/scripts/df-cloud-doctor.sh
```

No renders, TTS, transcriptions, image/audio generation, model downloads, provider calls, installs of heavy media dependencies, paid services or marketplace submissions.

## Resumption instructions

1. `git -C ~/Documents/drishyaforge fetch origin --prune`, compare `git rev-parse main` with `git ls-remote origin refs/heads/main`, and verify `git status --short` is clean.
2. Read `docs/ENGINE_COMPLETION_MATRIX.md` and this file; work the highest-priority open/partial groups in order: characters/animation, speech/sound, editorial/templates, assets/rights, performance, remote MCP/auth, security/docs.
3. Add source modules plus lightweight `node:test` cases in `test/`; wire entry points through lead-owned modules via focused integration commits. Never edit `.githooks/` or `tools/guard.mjs` to bypass checks.
4. Commit meaningful milestones with `harshal1900` identity, no co-author trailers, then `git push origin main` (normal, non-force) after verifying guard and lightweight checks.
5. Update matrix rows with source files, connected entry points, checks run, runtime NOT RUN and remaining conditions. Do not relabel red/orange audit statuses to claim completion.
6. Preserve private Studio, acceptance clone, `gh-pages`, caches, credentials and personal folders. Clean only verified redundant worktrees with no unique changes after successful push.
