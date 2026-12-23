# DrishyaForge integrations handoff

Branch: `opencode/integrations`. Worktree: `/Users/harshal/Documents/drishyaforge-worktrees/opencode-integrations`. Baseline: `ab0a569d73366124322fe9c443100b21341c8e5f` (`origin/main`, verified after `git fetch origin --prune`). Phase 1 commit: `fba55be` (`feat: add plugin packages, cloud scaffolding and lightweight CI`).

`docs/ENGINE_COMPLETION_MATRIX.md` is read-only evidence of audit scope. It lists IDs as "open" with empty columns and states the original per-ID audit text is not in this repository; only section-level requirements are present. This handoff records section-level evidence for the assigned IDs without inferring narrower per-ID meanings and without editing the matrix.

## Implementation details

- Version authority: `integrations/plugins/versions.json` pins `0.1.0-alpha.1`, `engineVersion 0.1.0-alpha`, `publicBaseline ab0a569` and six packages with literal local-only statuses.
- Runtime contract: every executable package forwards stdio to `$DRISHYAFORGE_HOME/mcp/server.mjs` via a byte-identical copy of `integrations/tooling/templates/launcher.mjs`. `DRISHYAFORGE_WORKSPACE` must be `<repo>/workspace/` or outside the checkout; optional `DRISHYAFORGE_IMPORT_ROOTS` uses system path separators. No package bundles an engine, remote MCP server or credentials.
- `integrations/tooling/validate-packages.mjs` exports `root` and `validate(base)` plus a `--json` CLI. It checks version/registry parity, Claude marketplace relative sources and `${user_config.*}` declarations, Agent Plugins 1.0.0 manifests and `${PLUGIN_ROOT}` launcher resolution, Gemini `name` / `contextFileName` / settings allowlist, byte-for-byte canonical skill and launcher parity (34 checks), manual workflow triggers/cache/artifact upload, devcontainer Dockerfile resolution, notebooks, non-loopback HTTP URLs and embedded credential patterns (skipping its own regex source).
- `integrations/tooling/package-plugins.mjs` builds dependency-free deterministic ZIPs (fixed DOS timestamp, sorted entries, mode `0644`) for the six packages plus a marketplace bundle containing `.claude-plugin/marketplace.json`, `integrations/plugins/claude-code/` and `docs/PLUGIN_INSTALLATION.md`. Outputs go to gitignored `integrations/dist/` with `checksums.sha256`, `release-manifest.json` and `integrations/dist/.gitignore` (`*`, `!.gitignore`). Only `integrations/dist/.gitignore` is tracked; generated archives, caches and manifests are never committed.
- `integrations/tooling/test-packages.test.mjs` runs 6 lightweight `node:test` cases (validation, truthful registry statuses, launcher parity, manual workflow safety, lightweight devcontainer/notebooks, deterministic packaging checksums). No media rendering, model downloads or network calls.
- Repository safety hooks remain enabled (`core.hooksPath=.githooks`); no files under `scripts/`, `tools/`, `engine/`, `mcp/`, `api/` or canonical `skills/drishyaforge/` were changed. `.github/workflows/ci.yml` was updated so ordinary pushes and pull requests run lightweight checks only (`npm ci`, `npm ci --ignore-scripts --prefix mcp`, `npm run typecheck`, `npm test`, package validation and tests); heavy media acceptance moved to a `workflow_dispatch`-only job gated by `run_media_acceptance`.

## §9 Plugins and interoperability (`INT-11`–`INT-15`)

Section requirement: "Package, Claude, ChatGPT/Codex, Gemini and generic plugins, remote MCP, parity registry."

Assigned evidence:

- Parity registry and version authority: `integrations/plugins/versions.json` (`0.1.0-alpha.1`, `engineVersion 0.1.0-alpha`, `publicBaseline ab0a569`, six packages with truthful local-only statuses).
- Claude Code: `.claude-plugin/marketplace.json`, `integrations/plugins/claude-code/.claude-plugin/plugin.json`, `.mcp.json`, `userConfig`, `skills/drishyaforge/`, `README.md`.
- ChatGPT/Codex: `integrations/plugins/chatgpt/{plugin.json,mcp.json,mcp.remote.example.json,launcher.mjs,README.md}` and `integrations/plugins/codex/{plugin.json,.codex-plugin/plugin.json,mcp.json,.mcp.json,config.toml.example,launcher.mjs,README.md}`. Agent Plugins 1.0.0 schemas only; public directory prerequisite (hosted remote MCP and partner allowlist) documented, not implemented.
- Gemini CLI: `integrations/plugins/gemini/drishyaforge/{gemini-extension.json,GEMINI.md,launcher.mjs,README.md}`; `name` matches directory, `settings` allowlists `DRISHYAFORGE_HOME` and `DRISHYAFORGE_WORKSPACE`.
- Generic MCP clients and shared instructions: `integrations/plugins/mcp-client/`, `integrations/plugins/shared/`.
- Canonical launcher `integrations/tooling/templates/launcher.mjs` forwards stdio to `$DRISHYAFORGE_HOME/mcp/server.mjs`; no duplicate engine or remote MCP server.
- Canonical skill parity: `skills/drishyaforge/SKILL.md` and `references/*.md` byte-compared against all six packages (34 parity checks total including launchers).
- Docs: `docs/PLUGIN_INSTALLATION.md`, `docs/PLUGIN_MARKETPLACE_SUBMISSION.md`, `integrations/plugins/README.md`, updated `integrations/README.md`.

Checks run: `node integrations/tooling/validate-packages.mjs` (passed), `node --test integrations/tooling/test-packages.test.mjs` (6/6 passed), `node integrations/tooling/package-plugins.mjs` (7 deterministic archives and checksums; `unzip -t` OK).

Not verified: live Claude Code, ChatGPT, Codex, Gemini CLI or generic MCP client connections; remote MCP (`INT-16` / core team), marketplace submission, public directory listing.

## §10 Cloud acceptance (`CLD-02`–`CLD-10`)

Section requirement: "Headless setup, container, manual workflow, Colab and Kaggle notebooks."

Assigned evidence:

- Devcontainer: `.devcontainer/devcontainer.json` (builds `integrations/cloud/Dockerfile`, non-root `dev`, check-only `postCreateCommand`, persistent npm cache volume, port 4317).
- Container image: `integrations/cloud/Dockerfile` (Node 22 bookworm slim, headless Chromium libraries, no weights, no auto render).
- Lightweight scripts: `integrations/cloud/scripts/df-cloud-setup.sh` (`--check-only` default, `--install` Node dependencies only), `df-cloud-doctor.sh` (read-only diagnostic, exits non-zero on required dependency misses).
- Manual workflow: `integrations/cloud/workflows/acceptance.yml` (`workflow_dispatch` only, cache, artifact upload, `run_render` default false).
- Notebooks: `integrations/cloud/colab/drishyaforge_acceptance.ipynb`, `integrations/cloud/kaggle/drishyaforge_acceptance.ipynb` (configurable branch pin, lightweight setup, diagnostics and packaging, no weights or renders in code cells).
- Docs: `docs/CLOUD_ACCEPTANCE.md`, `integrations/cloud/README.md`.

Checks run: `bash integrations/cloud/scripts/df-cloud-setup.sh --check-only` (passed), `bash integrations/cloud/scripts/df-cloud-doctor.sh` (expected `MISS` for uninstalled root/MCP dependencies, exit 2; no install/weights/render performed), validation and lightweight tests above.

Not verified: container build, Codespaces launch, Colab/Kaggle execution, manual workflow execution, full `npm run setup` or rendered acceptance. `.github/workflows/ci.yml` no longer renders on push/PR; media acceptance is manual only.

## §11 Safety and docs (`SEC-10`–`SEC-12`)

Section requirement: "Screening, TTS advisories, setup and doctor, documentation."

Assigned evidence within integration scope: installation, submission preparation, cloud acceptance and package/tooling READMEs; lightweight setup and doctor scripts; deterministic validation and packaging with no embedded credentials, insecure non-loopback URLs, published video or approval bypass. Package manifests and launcher use only local stdio to the existing engine MCP server. Repository safety hooks in `.githooks/` are preserved.

Out of scope / Claude-owned: engine screening and TTS advisories, core setup/doctor changes, remote MCP/auth and CI changes. No live security review has been performed by this integration worker.

## Remaining dependencies

1. **Core engine / remote MCP (Claude):** hosted streamable-HTTP MCP endpoint with OAuth, authentication and core tool contracts (`INT-16`), plus final integration. Required before any public ChatGPT/Codex directory submission.
2. **Repository owner:** run and review live client checks (`claude plugin validate`, `gemini extensions install`, Codex/ChatGPT local plugin load) on an approved baseline.
3. **Human-approved acceptance:** `npm run setup`, container/Codespaces/Colab/Kaggle/manual workflow runs and watching/listening to previews; none were run here.
4. **Marketplace submissions (owner only):** Claude Anthropic directory (paid plan), OpenAI partner allowlist or hosted remote MCP, Gemini CLI gallery; no submission performed.
5. **Matrix audit (core team):** original per-ID text for `INT-11`–`INT-15`, `CLD-02`–`CLD-10`, `SEC-10`–`SEC-12` is not in this repository; update `docs/ENGINE_COMPLETION_MATRIX.md` after integration using this handoff as separate evidence.

## Integration instructions for the next engineer

1. Fetch and inspect the branch: `git fetch origin --prune`, `git checkout opencode/integrations`, `git log --oneline -5`, `git show --stat`, and read `docs/OPENCODE_INTEGRATIONS_LEDGER.md` for exact commit SHAs.
2. Confirm exclusions: `git status --porcelain` is clean and `git ls-files integrations/dist` lists only `.gitignore`; generated ZIPs/checksums/manifests, `node_modules/`, `tts/models/`, `out/`, `public/`, `.env*` and `/workspace/` are never committed.
3. Run lightweight checks before and after merging core work: `node integrations/tooling/validate-packages.mjs`, `node --test integrations/tooling/test-packages.test.mjs`, `node integrations/tooling/package-plugins.mjs`, `bash integrations/cloud/scripts/df-cloud-setup.sh --check-only`, `bash integrations/cloud/scripts/df-cloud-doctor.sh`, `node tools/guard.mjs pre-commit`.
4. Rebase/merge only after Claude's core engine and remote MCP/auth land; keep `.github/workflows/ci.yml` lightweight on push/PR and do not disable `.githooks`.
5. When `origin/main` advances, update `publicBaseline` in `integrations/plugins/versions.json`, re-run validation/packaging, and refresh install/submission docs if client requirements change.
6. Perform live client and cloud acceptance only with explicit human approval, record results against the matrix, and leave pushing/merging to the repository owner.

## Cross-cutting constraints

- Committed on `opencode/integrations` from `/Users/harshal/Documents/drishyaforge-worktrees/opencode-integrations`; no push, merge, render, model download, paid API call, deployment or marketplace submission performed.
- Primary checkout `/Users/harshal/Documents/drishyaforge` untouched on `main`.
- Proceed with core integration, remote MCP/auth and core tool contracts on the shared branch; keep push/PR CI lightweight.
