# DrishyaForge development handoff

Rules and procedure: [docs/ENGINEERING.md](docs/ENGINEERING.md). Status per requirement: [docs/ENGINE_COMPLETION_MATRIX.md](docs/ENGINE_COMPLETION_MATRIX.md).

## Resume here

Written 2026-12-24. Target public release: Sunday 2026-12-27.

**Where the work is.** Public engine `https://github.com/harshal1900/drishyaforge`, primary checkout `/Users/harshal/Documents/drishyaforge` (on `main`). The final development cycle is on the local branch `engine-completion`: it starts at `9b96f4b` (the `main` and `origin/main` it was cut from), its code ends at `63a4ac2`, and a documentation commit follows. It is not yet in `main` and not pushed.

**What it contains** (`git log 9b96f4b..engine-completion`): FFmpeg detection fixed; installed package (tarball or Git URL) made functional; voice add-on libraries patched; atomic storage quotas; recovery of killed jobs; quarantine management; captions of converted episodes in recorded phrases; provider costs filtered on every hosted surface; defect fixes; engineering instructions; documentation.

**Verified**, on macOS only:

- The 554 tests affected by the changes: 552 pass, 2 skipped. Typecheck passes.
- The install smoke test (`node test/install-smoke.mjs`) and plugin package validation pass.
- On the documentation changes: `node --test test/docs.test.mjs test/integration.test.mjs test/package.test.mjs test/cloud.test.mjs`.
- A Git-URL install from a local clone into an empty project ran `capabilities` and `doctor`.

**Not verified:** CI has not run on any of this (its last passing run was on `main` at `9b96f4b`), so Windows and Linux behaviour of the new code is unknown. Nothing has been rendered or synthesised, no media was processed with FFmpeg, and no model or provider was called. Runtime acceptance has not started.

**Next steps, in order**

1. Consolidate: in the primary checkout, confirm `git status` is clean, then `git merge --ff-only engine-completion`. If `main` has moved, merge it into `engine-completion` first and rerun the affected tests.
2. Push `main` (no force), with the owner's permission. The repository guard may stop an agent; do not work around it, ask the owner to push.
3. `git ls-remote origin refs/heads/main` must equal `git rev-parse main`. Watch CI: Windows, macOS, Ubuntu and the Node 22.18 job (`oldest-node`). Fix what fails. Do not dispatch `acceptance.yml`.
4. Only after the push is confirmed, remove merged worktrees that hold nothing uncommitted (`git worktree list`): those under `.claude/worktrees/` and the `wave1/*`, `wave2/*`, `wave3/*` ones under `../drishyaforge-worktrees/` if present. Keep `opencode-integrations` and anything you did not create or cannot account for.
5. The owner runs cloud acceptance ([docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)), not on their MacBook, including the voice check in [docs/VA-001.md](docs/VA-001.md).
6. The owner decides what is in [release readiness](docs/ENGINE_COMPLETION_MATRIX.md#release-readiness): version and `private` in `package.json`, shipping the voice add-on, the CLI `transcript` and `publish` approval behaviour.

**Keep untouched:** the private Studio, the acceptance clone, `gh-pages` and unrelated personal folders.

**Known limits, not defects being worked:** listed under release readiness in the matrix. Also: catalogue reuse keeps the first import's other rights; recordings without measured word timings are not divided; the CLI, not REST or MCP, is the only way to release a quarantined file.

## Behaviour changes to tell users

- Unlicensed rigs and service voices without stated terms block final renders until confirmed.
- A final render needs an approved storyboard (when there is one) and a preview approval bound to the outputs.
- Model reviews above 0.05 USD need `DRISHYAFORGE_BRAIN_MAX_COST_USD` raised.
- Hosted customers who are not cost administrators send `maxCredits`, not `maxUsd`; server-run hosted renders use the built-in voice unless the embedder runs a hooked worker ([docs/PROVIDERS.md](docs/PROVIDERS.md)).
- Timeline projects without tracks now need the FFmpeg mix.
- Engines serving remote clients have storage quotas by default.

## Checks

```bash
npm run typecheck
node --test test/<affected>.test.mjs
node test/install-smoke.mjs
node integrations/tooling/validate-packages.mjs
node --test integrations/tooling/test-packages.test.mjs
```

No renders, speech synthesis, model downloads, provider calls, paid services or marketplace submissions during development.

Earlier milestone logs are in this file's Git history (`git log -p -- DEVELOPMENT_HANDOFF.md`).
