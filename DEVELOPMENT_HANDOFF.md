# DrishyaForge development handoff

Rules and procedure: [docs/ENGINEERING.md](docs/ENGINEERING.md). Status per requirement: [docs/ENGINE_COMPLETION_MATRIX.md](docs/ENGINE_COMPLETION_MATRIX.md).

## Resume here

### Current state, 2026-12-24

Public engine `https://github.com/harshal1900/drishyaforge`, primary checkout `/Users/harshal/Documents/drishyaforge`. Target public release: Sunday 2026-12-27.

The five final-completion workstreams (visual composition; media intake and editing; voice, audio and characters; AI providers and research; cloud and installation) are merged on `engine-completion` (from `3b9695e`), and the documents are refreshed on top. On macOS: typecheck clean, 660 tests pass, install smoke test and plugin validation pass. Root dependencies changed, so run `npm ci` first. **CI has not run on it**; nothing was rendered, synthesised, built as a container or sent to a provider.

Matrix: 55 rows implemented in source, 0 partial, 0 missing. CI run 51642443196 on `d77bcd4`: the container and notebooks jobs, Ubuntu and Node 22.18 passed; Windows failed two tests (job record replacement, a scanner test), fixed afterwards and not yet run on Windows; macOS was still waiting for a runner. Next: owner push, CI, worktree removal, cloud acceptance.

Next, in order:

1. Merge the independent engineering and security review and its fixes. Include `test/storage.test.mjs` "processes importing at the same moment", which failed once under load (100318 > 83686), and the two add-on installers (`engine/addon-install.mjs`, `scripts/addon.mjs`).
2. Fast-forward `main`.
3. The owner pushes (no force; the repository guard stops agents).
4. Check CI on all jobs (the macOS job of run 51617336297 got no runner). Do not dispatch `acceptance.yml`.
5. Remove merged worktrees under `.claude/worktrees/` that are clean. `opencode-integrations` is kept on purpose.
6. The owner runs cloud acceptance ([readiness report](docs/CLOUD_ACCEPTANCE.md#readiness-report-2026-12-24)), not on their MacBook.

Open owner decisions: a `DRISHYAFORGE_CONTACT` default for Wikimedia requests; no Hindi Piper voice is cleared for commercial use; whether to offer the CC BY-SA 4.0 Gujarati voice; package `private`/version; shipping the voice add-on ([VA-001](docs/VA-001.md)); CLI `transcript` and `publish` approval behaviour. Full list: [matrix](docs/ENGINE_COMPLETION_MATRIX.md#cannot-be-completed-without-outside-verification-or-the-owner).

## The earlier development cycle (on `main`)

It starts at `9b96f4b` and was pushed at `a24e596`.

**What it contains** (`git log 9b96f4b..a24e596`): FFmpeg detection fixed; installed package (tarball or Git URL) made functional; voice add-on libraries patched; atomic storage quotas; recovery of killed jobs; quarantine management; captions of converted episodes in recorded phrases; provider costs filtered on every hosted surface; defect fixes; engineering instructions; documentation.

**Verified:**

- CI run 51613481568 on `a24e596` passed on Ubuntu, macOS, Windows and the Node 22.18 job: typecheck, the whole test suite, the install smoke test, plugin package validation and the voice add-on install and import.
- On macOS before that: the affected tests, and a Git-URL install from a local clone that ran `capabilities` and `doctor`.

**Not verified:** nothing has been rendered or synthesised, no media was processed with FFmpeg, and no model or provider was called. Runtime acceptance has not started.

**Keep untouched:** the private Studio, the acceptance clone, `gh-pages` and unrelated personal folders.

**Known limits, not defects being worked:** listed under release readiness in the matrix. Also: catalogue reuse keeps the first import's other rights; recordings without measured word timings are not divided; the CLI, not REST or MCP, is the only way to release a quarantined file.

## Behaviour changes to tell users

- Rig characters in scenes without mouth cues now move their mouths.
- Unknown `audio.mix.processing` keys fail validation.
- A final render refuses a script with no bundled or project font, and requested clean-up without a capable FFmpeg.
- The engine has new root dependencies (fonts, `fontkit`).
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
