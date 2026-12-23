# OpenCode integrations task ledger

Maintained on branch `opencode/integrations` in worktree `/Users/harshal/Documents/drishyaforge-worktrees/opencode-integrations`.

## Commit SHAs

- `ab0a569d73366124322fe9c443100b21341c8e5f` — `origin/main` baseline verified after `git fetch origin --prune` (`Keep narration through split, trim and jump cuts, and record remaining gaps [skip ci]`).
- `fba55be` — `feat: add plugin packages, cloud scaffolding and lightweight CI` (80 files; Phase 1 implementation, docs, tests, CI fix).
- Integration commits on `opencode/integrations`: see above.

## Completed

- Verified correct repository `/Users/harshal/Documents/drishyaforge` (origin `https://github.com/harshal1900/drishyaforge`); ignored mistaken `/Users/harshal/Documents/drishyaforge-studio` checkout.
- Created isolated worktree and branch `opencode/integrations` from `origin/main`; kept local hooks path `.githooks`; left primary checkout clean on `main`.
- Checked official plugin/extension docs (Claude Code, Agent Plugins, Codex MCP, Gemini CLI extensions) and recorded truthful manifest schemas and prerequisites.
- Created version registry `integrations/plugins/versions.json` (`0.1.0-alpha.1`, `publicBaseline ab0a569`) and Claude marketplace catalog `.claude-plugin/marketplace.json`.
- Created six plugin/extension packages (`claude-code`, `chatgpt`, `codex`, `gemini/drishyaforge`, `mcp-client`, `shared`), canonical launcher template, and byte-identical skill/launcher copies (34 parity checks).
- Created validation and deterministic packaging scripts plus lightweight tests (6/6 passing); packaging produced 7 ZIP archives with stable checksums in gitignored `integrations/dist/`.
- Created cloud acceptance scaffolding: `.devcontainer/devcontainer.json`, `integrations/cloud/Dockerfile`, setup/doctor scripts, manual `workflow_dispatch` workflow, Colab and Kaggle notebooks.
- Created `docs/PLUGIN_INSTALLATION.md`, `docs/PLUGIN_MARKETPLACE_SUBMISSION.md`, `docs/CLOUD_ACCEPTANCE.md`, `docs/OPENCODE_INTEGRATIONS_HANDOFF.md`, `docs/OPENCODE_INTEGRATIONS_LEDGER.md`, package/cloud/tooling READMEs, and updated `integrations/README.md`.
- Updated `.github/workflows/ci.yml` so ordinary pushes and pull requests run lightweight checks only; heavy media acceptance moved to a `workflow_dispatch` job gated by `run_media_acceptance`.
- Ran lightweight verification only: `node integrations/tooling/validate-packages.mjs`, `node --test integrations/tooling/test-packages.test.mjs`, `node integrations/tooling/package-plugins.mjs`, `bash integrations/cloud/scripts/df-cloud-setup.sh --check-only`, `bash integrations/cloud/scripts/df-cloud-doctor.sh`.

## Decisions

- Development-only packaging with literal status text; no live client, remote MCP endpoint, marketplace submission or cloud acceptance is claimed.
- Reuse existing `mcp/server.mjs`, `engine/cli.mjs`, REST API and `skills/drishyaforge/`; launchers only forward stdio to the engine checkout.
- All remote URLs in examples use `https://mcp.example.invalid/drishyaforge`; normal GitHub pushes/PRs must not render videos.
- Do not modify core-owned files (`engine/`, `mcp/`, `api/`, `scripts/`, `tools/`, `package.json`, `.githooks/`, `.github/workflows/ci.yml`, canonical `skills/drishyaforge/`, `docs/ENGINE_COMPLETION_MATRIX.md`).
- No commits, pushes, merges or history rewrites without explicit user confirmation.

## Changed files (uncommitted)

- `.claude-plugin/marketplace.json`
- `.devcontainer/devcontainer.json`
- `docs/CLOUD_ACCEPTANCE.md`
- `docs/OPENCODE_INTEGRATIONS_HANDOFF.md`
- `docs/OPENCODE_INTEGRATIONS_LEDGER.md`
- `docs/PLUGIN_INSTALLATION.md`
- `docs/PLUGIN_MARKETPLACE_SUBMISSION.md`
- `integrations/README.md`
- `integrations/cloud/**` (Dockerfile, README.md, scripts, workflow, Colab/Kaggle notebooks)
- `integrations/plugins/**` (versions.json, README.md, six packages with manifests/launchers/skills)
- `integrations/tooling/**` (validate-packages.mjs, package-plugins.mjs, test-packages.test.mjs, templates/launcher.mjs, README.md)
- `.github/workflows/ci.yml`
- `integrations/dist/.gitignore` (ignores generated archives; commit this file only)
- Build output (gitignored, not for commit): remaining files in `integrations/dist/`

## Remaining tasks

- Stage intended files, run `node tools/guard.mjs pre-commit`, and commit milestones on `opencode/integrations` only when explicitly asked.
- Integrate Claude's core engine, remote MCP/auth, core tool contracts and `.github/workflows/ci.yml` auto-render fix before any merge.
- Run real client checks (`claude plugin validate`, `gemini extensions install`, Codex/ChatGPT local plugin load) in clean local sessions on an approved baseline.
- Complete `docs/ENGINE_COMPLETION_MATRIX.md` per-ID audit with the core team once original per-ID text is available; keep this handoff separate.
- Cloud acceptance (`npm run setup`, Codespaces, Colab, Kaggle, manual workflow) remains a human-approved future step.

## Resumption instructions

1. Work only in `/Users/harshal/Documents/drishyaforge-worktrees/opencode-integrations` on `opencode/integrations`; re-run `git status --short` and `git log --oneline origin/main -5` before continuing.
2. Validate before editing: `node integrations/tooling/validate-packages.mjs` and `node --test integrations/tooling/test-packages.test.mjs`.
3. Keep repository safety hooks enabled; never commit secrets, archives from `integrations/dist/`, generated media or files under `workspace/`, `out/`, `captures/` or `credentials/`.
4. Run lightweight checks only; no video rendering, model downloads, paid APIs, deployments or marketplace submissions.
