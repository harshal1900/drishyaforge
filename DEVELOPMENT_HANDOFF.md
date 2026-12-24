# DrishyaForge development handoff

Rules and procedure: [docs/ENGINEERING.md](docs/ENGINEERING.md). Status per requirement: [docs/ENGINE_COMPLETION_MATRIX.md](docs/ENGINE_COMPLETION_MATRIX.md).

## Resume here

Written 2026-12-24. Target public release: Sunday 2026-12-27.

**Where the work is.** Public engine `https://github.com/harshal1900/drishyaforge`, primary checkout `/Users/harshal/Documents/drishyaforge` (on `main`). The final development cycle is on `main` and on GitHub: it starts at `9b96f4b` and was pushed at `a24e596`; a commit recording the CI result follows and may still need pushing.

**What it contains** (`git log 9b96f4b..a24e596`): FFmpeg detection fixed; installed package (tarball or Git URL) made functional; voice add-on libraries patched; atomic storage quotas; recovery of killed jobs; quarantine management; captions of converted episodes in recorded phrases; provider costs filtered on every hosted surface; defect fixes; engineering instructions; documentation.

**Verified:**

- CI run 51613481568 on `a24e596` passed on Ubuntu, macOS, Windows and the Node 22.18 job: typecheck, the whole test suite, the install smoke test, plugin package validation and the voice add-on install and import.
- On macOS before that: the affected tests, and a Git-URL install from a local clone that ran `capabilities` and `doctor`.

**Not verified:** nothing has been rendered or synthesised, no media was processed with FFmpeg, and no model or provider was called. Runtime acceptance has not started.

**Next steps, in order**

1. If the commit recording this result is not on GitHub yet, push `main` (no force; the repository guard stops agents, so the owner does it) and check that CI stays green. Do not dispatch `acceptance.yml`.
2. The merged agent worktrees are removed. `opencode-integrations` is kept on purpose.
3. The owner runs cloud acceptance ([docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)), not on their MacBook, including the voice check in [docs/VA-001.md](docs/VA-001.md).
4. The owner decides what is in [release readiness](docs/ENGINE_COMPLETION_MATRIX.md#release-readiness): version and `private` in `package.json`, shipping the voice add-on, the CLI `transcript` and `publish` approval behaviour.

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
