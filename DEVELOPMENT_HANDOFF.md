# DrishyaForge development handoff

Public engine: `https://github.com/harshal1900/drishyaforge`. Primary checkout: `/Users/harshal/Documents/drishyaforge` on `main`, clean after `b232d00`. Private Studio (`~/Documents/drishyaforge-studio`), acceptance clone, `gh-pages` and personal folders are untouched.

## Current state

- Resume from "Milestone log, gap round" and its "Exact next steps" at the end of this file; the sections between are history.
- `docs/ENGINE_COMPLETION_MATRIX.md` is the status table: 45 complete, 10 partial, 0 missing. Runtime media and provider checks remain NOT RUN; acceptance has not started.
- `.github/workflows/ci.yml` runs lightweight checks on push and pull request; media acceptance is the manual `acceptance.yml`.

## Claude Code session, 2026-12-23 (after 512075b)

Merged on `engine-completion` with targeted mock tests and typecheck; nothing rendered or run against a provider.

| Commit | Content |
| --- | --- |
| `54dd7fc` | Windows: a workspace on another drive was rejected (main CI failure) |
| `63e42c4`, `ff1f389` | Cast-aware and custom templates, storyboard, claim checking, B-roll; `setStoryboard`, `setResearch` |
| `b0e7caf` | Timeline mix planner, voice negotiation, local voice, recognition, alignment, beats |
| `7cdf7f4`, `ed854c7` | Data-only rigs, pose runtime, rig/set/camera rendering; validation and `setCast`, `setCharacters`, `setSets` |
| `95254a0` | Rights gate, asset discovery, sound import, data checks |
| `e31a7d6` | Targeted revision, storyboard approval, presentation intake, capture planning, review adapters, ad variants |

Since that table: `1f97e15`, `430fbb6` and `3c3c314` connected the rights gate, track mix, final-mode checks, and the editorial, intake, asset, rig and timing tools to CLI, REST and MCP. An independent review (merged in `59e7f6f`) then fixed rights-gate gaps for set pictures and atlases, remote tenants spending the operator's voice budget, stale storyboard approval, a mixer hang at speed 0, over-long clips, cached sound ignoring mix rules, silent track-only videos passing QA, and a PDF reader stall.

Checked: the 63 test files that import changed code (321 pass), typecheck, plugin package validation. Nothing rendered; no FFmpeg, voice or provider run. Windows fixes are unverified until CI runs there.

Decisions: a cast member drawn on screen must name a rig (`pip` and `moss` are examples); no drawing is substituted. Remote tenants use the local voice only.

Owner decisions open: AI voice takes are not covered by the final rights gate or credits.

Remaining, in suggested order: an operation that writes `audio.tracks` (the FFmpeg mix is unreachable for clients without it); enforce storyboard approval at render; connect `resumeJob`; connect transcription, alignment and beat tools; fill the asset catalogue on import; renderer support for grading, blend and vector masks; gate rig licences; bind approvals to formats and quality; remote project and disk quotas; continuity bible. The matrix lists the rest.

The original per-ID audit text is not available. The per-ID descriptions in the matrix are unverified; do not treat them as the audit's meaning.

Workers use `~/Documents/drishyaforge-worktrees/{characters,editorial,audio,assets,render,interop}` on `wave1/*`.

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

## Milestone log, 2026-12-23 (third round, after 9a58c25)

Six workers run in the reused worktrees: core/continuity/approvals (`editorial`), editing/lip-sync (`render`), audio (`audio`), assets/rights (`assets`), performance (`characters`), packaging/cloud/docs (`interop`). Lead added `setContinuity` and track operations (`08cd34c`, `98daf71`).

- `b16ed12` audio merged: connected voice registry, transcription/alignment, tracks, beats. 29 targeted tests and tsc pass.
- `a4aece1` performance merged: resume through every client, limits/quotas, stream check with re-encode fallback, metrics, job QA.
- `c388449` core merged: continuity bible, storyboard approval required for finals, approvals bound to outputs, legacy adapter. A retry passes every final-render gate. 110 targeted tests and tsc pass.
- CI on `9a58c25`: Windows and Ubuntu pass every step; macOS got no runner (GitHub capacity) and was re-run.
- Still running: editing/lip-sync, assets/rights, packaging/cloud/docs. Next: merge them, independent review, push by the owner, CI on three systems.
- `f1be534` packaging merged: package config and SDK, manual `acceptance.yml` (media moved out of `ci.yml`), setup/doctor tests, docs. SDK methods added for the new routes.
- `84d1282` editing merged: continuous speed ramps, grading/blend/masks drawn, framing and stabilisation tracks, LUT derive, aligned lip-sync. 136 targeted tests, tsc and package validation pass.
- Still running: assets/rights. Then independent review.
- `012c664` assets merged: catalogue filled by imports, font/atlas checks, quarantine, rig and voice rights, consent records. All six workstreams are in. 350 tests in the 78 affected files, tsc and package validation pass.
- Behaviour changes to tell users: unlicensed rigs and service voices without stated terms block final renders until confirmed; final renders need a storyboard approval (when there is one) and a preview approval bound to the outputs.
- Next: independent review, then remaining partial rows. Publishing main to GitHub is the owner's step; CI has not run on anything after `9a58c25`.
- `5646377` and the commit after it: independent review of all six merged (catalogue voice rights, hosted framing running operator ffmpeg, `rig:`/`voice:` confirmations, ramp size cap); lead added consent check before synthesis and track id rules. 355 tests in 80 affected files, tsc, package validation pass.
- Known, not fixed: derived files count twice against quota; a very large inline FFmpeg filter graph may exceed the Windows command-line limit; catalogue reuse keeps the first import's other rights; a hosted embedder that never calls `requireScanning` gets no forced scan.
- Running: gap workers (visual review loop, research fetch, RTL, provider counts in `editorial`; legacy adapter and parity in `render`).
- `43661fe` gap work and its review merged. 44 requirements complete, 11 partial, 0 missing. 371 tests in 84 affected files, tsc, package validation and package tests pass on macOS.

## Milestone log, 2026-12-23 (gap round, after 6cbfcb8)

CI run 51507641551 on `6cbfcb8` passed on Windows, Ubuntu and macOS (macOS on a re-run; GitHub had not assigned a runner).

- Legacy conversion: scenes are drawn by their own templates through a `legacy` layer; progress bar, speaker names and pronunciations carry over.
- One FFmpeg mixer for every render; long filter graphs go in a file and many inputs are batched (Windows command length).
- Chinese, Japanese and Korean line breaking; child CPU and memory sampled on Linux, macOS and Windows; per-render usage.
- Quota counts derived files once; hosted surfaces require upload scanning; rights only tighten.
- Owner decision applied: hosted provider costs go to cost administrators only (default: nobody). Customers see their own credit consumption. No pricing logic is in this repository; the embedder supplies the ledger.
- Provider budgets cover review, planning, voice, generation and transcription.
- Recorded narration divides at measured word gaps.
- Independent review fixes merged.

Behaviour changes: model reviews above 0.05 USD need `DRISHYAFORGE_BRAIN_MAX_COST_USD` raised; hosted non-admins send `maxCredits`, not `maxUsd`; server-run hosted renders use the built-in voice unless the embedder runs a hooked worker (docs/PROVIDERS.md); timeline projects without tracks now need the FFmpeg mix.

### Exact next steps (start here)

1. The owner publishes local `main` to GitHub (the repo guard stops agents). Watch CI and fix whatever fails. Do not dispatch the acceptance workflow.
2. After `git ls-remote` shows the same SHA, the worktrees under `../drishyaforge-worktrees/` on `wave1/*`, `wave2/*` and `wave3/*` branches may be removed. Keep `opencode-integrations`.
3. The partial rows that are left need real runs, user-installed tools, network installs or a video provider; see the matrix.
4. Open minor points: quotas are not atomic; quarantined files have no hosted purge; a killed derive leaves cache files; an embedder extension that writes the response itself bypasses cost filtering; captions of converted episodes show whole lines, not the legacy recorded phrases; preview audio may overlap or gap by about a frame at a divided line.
