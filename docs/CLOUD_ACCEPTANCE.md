# Cloud acceptance infrastructure (development only)

These environments are exclusively for **future acceptance testing**, not commercial hosting. No render, model download, paid API call or external deployment is performed by this package. `.github/workflows/ci.yml` runs lightweight checks only on ordinary pushes and pull requests; heavy media acceptance is opt-in under `workflow_dispatch` with `run_media_acceptance`. The workflow here is also `workflow_dispatch` only.

## Lightweight commands

```bash
bash integrations/cloud/scripts/df-cloud-setup.sh --check-only
bash integrations/cloud/scripts/df-cloud-setup.sh --install
bash integrations/cloud/scripts/df-cloud-doctor.sh
node integrations/tooling/validate-packages.mjs
node integrations/tooling/package-plugins.mjs
```

`--check-only` is the default in Codespaces and prints paths plus validation without installing packages. `--install` runs `npm ci` and `npm ci --ignore-scripts --prefix mcp` only; it does not download voice weights or a browser. `df-cloud-doctor.sh` checks Node 22.18+, git, engine/MCP entry points, dependencies, workspace writability, `.githooks` presence, plugin manifests and optional Docker/voice; it exits non-zero on required misses.

## GitHub Codespaces and development container

`.devcontainer/devcontainer.json` builds `integrations/cloud/Dockerfile` (Node 22 bookworm slim with headless Chromium libraries, `git`, `zip`/`unzip`, non-root user `dev`). `DRISHYAFORGE_WORKSPACE` defaults to `/workspaces/.drishyaforge`, outside the checked-out repo but inside the persistent `/workspaces` area; the npm cache uses a named Docker volume. Port 4317 (REST API) is forwarded. `postCreateCommand` runs the check-only setup.

In Codespaces, download results with `gh codespace cp` from `/workspaces/.drishyaforge/outputs/` and `integrations/dist/`. To run full acceptance, approve `npm run setup` explicitly inside the Codespace; it is not automatic.

Standalone container use: build the Dockerfile, mount a checkout at `/workspaces/drishyaforge` and a persistent workspace at `/workspaces/.drishyaforge`.

## Google Colab and Kaggle notebooks

`integrations/cloud/colab/drishyaforge_acceptance.ipynb` and `integrations/cloud/kaggle/drishyaforge_acceptance.ipynb` clone a configurable `DRISHYAFORGE_REF` (default `main`; pin a reviewed commit for acceptance), run lightweight setup, diagnostics, package validation and deterministic packaging, and archive `integrations/dist/` plus any existing outputs.

- Colab: `USE_DRIVE = False` uses `/content/drishyaforge-workspace` (session-scoped); `True` mounts Drive at `/content/drive/MyDrive/drishyaforge-workspace` for cache persistence. Downloads use `google.colab.files.download`.
- Kaggle: `/kaggle/working` is saved as downloadable notebook output; `/kaggle/input` can supply acceptance media via `DRISHYAFORGE_IMPORT_ROOTS`.

Neither notebook renders a video or downloads weights by default. Do not put secrets in notebook cells or share a notebook containing them.

## Manually triggered GitHub Actions workflow

`integrations/cloud/workflows/acceptance.yml` triggers **only** on `workflow_dispatch` with inputs:

- `scope`: `diagnostics`, `package-validation` (default), `setup-light`, `acceptance-smoke`.
- `run_render`: boolean default `false`. A single `examples/solar-system` render runs only when `scope == acceptance-smoke` **and** `run_render` is explicitly enabled by a human.
- `upload_artifacts`: boolean default `true`.

Cache persistence uses `actions/cache@v4` for `~/.npm`, root/MCP/voice `node_modules`, `tts/models` and `workspace/cache`. Downloadable artifacts (`actions/upload-artifact@v4`) include `integrations/dist/` archives, `df-cloud-doctor.log` and any `workspace/outputs/`, retained 14 days. `DRISHYAFORGE_WORKSPACE` is `${{ github.workspace }}/workspace` (gitignored, satisfies the engine's workspace rule).

## Safety

- Repository safety hooks in `.githooks/` are preserved; the container checks for them and never disables them.
- No secrets, provider credentials or tokens are stored in manifests, notebooks or workflow files.
- No workflow runs on `push` or `pull_request`.
- Human approval still gates preview exports and publishing is disabled in the engine.
