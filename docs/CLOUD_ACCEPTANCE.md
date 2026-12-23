# Cloud acceptance infrastructure (development only)

These environments are exclusively for **future acceptance testing**, not commercial hosting. No render, model download, paid API call or external deployment is performed by this package. `.github/workflows/ci.yml` runs lightweight checks only on ordinary pushes and pull requests; heavy media acceptance lives only in the manual workflow below.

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

Both notebooks check for Node 22.18+ first (set `INSTALL_NODE = True` to install it) and have separate cells for installing the renderer, planning, preview, status and final render, each behind a flag that starts off. Final approval is typed by a person in a terminal; a cell cannot do it, so without a terminal stop at the preview.

Neither notebook renders a video or downloads weights by default. Do not put secrets in notebook cells or share a notebook containing them.

## Manually triggered GitHub Actions workflow

[.github/workflows/acceptance.yml](../.github/workflows/acceptance.yml) starts **only** on `workflow_dispatch` (Actions tab, or `gh workflow run acceptance.yml --ref <branch or tag>`, run by a person). GitHub offers it once the file is on the default branch.

| Input | Default | Choices |
| --- | --- | --- |
| `scenario` | `checks` | `checks`, `fixture` (synthetic, silent), `solar-system`, `slow-seed` |
| `format` | `landscape` | `landscape`, `portrait`, `vertical`, `square` |
| `run_media` | off | install the renderer and render the scenario |
| `include_voice` | off | also install the local voice; required by `solar-system` and `slow-seed` ([VA-001](VA-001.md)) |
| `upload_artifacts`, `retention_days` | on, 7 | 1, 7 or 14 days |

Every run records the checked-out commit, validates and packages the plugins, installs Node dependencies and runs the diagnostic. The job is limited to 60 minutes, has read-only repository access and uses no secrets. Artifacts of a public repository can be downloaded by others, so render only public fixtures and examples. "The Second Draft of Morning" is not offered: it is a specification with no one-command render. The workflow has never been run.

## Generic cloud agent (Claude, ChatGPT and others on the web)

Reading a repository is not the same as running it. A chat that can only browse the code cannot render, and remote MCP only reaches an engine that someone is already running. Where the product gives a real execution sandbox with shell, Node 22.18+, enough disk and network access:

1. `git clone https://github.com/harshal1900/drishyaforge.git && cd drishyaforge`, then `git checkout <reviewed commit>`.
2. `node -v`, then `bash integrations/cloud/scripts/df-cloud-setup.sh --install` and `df-cloud-doctor.sh`.
3. Plan and edit text with `node engine/cli.mjs` ([text-only quickstart](../integrations/quickstart/README.md)). This needs no renderer.
4. Only in an authorised acceptance run: `npm run setup -- --no-voice`, then render a preview. It needs a headless browser and may be impossible in the sandbox; say so rather than substituting something else.
5. Copy your inputs in through the product's file upload and download outputs before the session ends; assume the sandbox is erased.
6. Approval stays with the person, in their own terminal. Never paste keys into a chat, and never enable a paid provider without saying what it costs.

No such product has been tried with this repository. Free tiers have their own limits and terms; do not work around them.

## Safety

- Repository safety hooks in `.githooks/` are preserved; the container checks for them and never disables them.
- No secrets, provider credentials or tokens are stored in manifests, notebooks or workflow files.
- No workflow runs on `push` or `pull_request`.
- Human approval still gates preview exports and publishing is disabled in the engine.
