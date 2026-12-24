# Cloud acceptance infrastructure (development only)

These environments are exclusively for **future acceptance testing**, not commercial hosting. No render, model download, paid API call or external deployment is performed by this package. `.github/workflows/ci.yml` runs lightweight checks only on ordinary pushes and pull requests; heavy media acceptance lives only in the manual workflow below.

## Readiness report (2026-12-24)

**Ready to start, nothing accepted yet.** The source is merged on `engine-completion`: typecheck, 660 tests, the install smoke test and plugin validation pass on macOS with stand-ins for models, services and media tools. CI has not run on it, and nothing has been rendered, synthesised, built as a container or sent to a provider. Acceptance is the owner's to run, not on the development Mac.

**Before starting**

1. Push, and get CI green on Ubuntu, macOS, Windows, Node 22.18 and the `container` job (which also runs the first real container build, the PDF add-on and, on Linux, the FFmpeg command lines).
2. Pin the reviewed commit (`DRISHYAFORGE_REF`).
3. Have: Node 22.18+, network access for installs and model downloads, disk for them (sizes in the [licence inventory](LICENSE_INVENTORY.md)); a GPU host only for generated video and, in practice, Indic Parler-TTS; people who read and listen to Hindi and Gujarati.

**Run in this order** (cheapest first; each link holds the steps)

| # | Area | Extra prerequisites | Steps |
| --- | --- | --- | --- |
| 1 | Clean install, container, Codespace, Colab, Kaggle | Docker, those services | CL-01 to CL-06 [below](#checks-to-run) |
| 2 | Renders, approvals, exports, QA, rigs, grading | headless browser | [acceptance guide](ACCEPTANCE.md) |
| 3 | Fonts, layout, composition, subject detection | `df detector install`, `df fonts install` | [visual composition](VISUAL_COMPOSITION.md) |
| 4 | PDF, decks, capture, transcripts, LUTs, stabilisation | add-ons, LibreOffice, whisper.cpp, full FFmpeg | [media intake](MEDIA_INTAKE.md#verification-still-to-do-on-real-media) |
| 5 | Voices, lip-sync, audio processing, VA-001 | voice add-on, eSpeak NG, Piper, Parler, MFA | [voices](VOICE.md#not-verified), [VA-001](VA-001.md) |
| 6 | Generated video | GPU, ComfyUI, Wan 2.2 | [video generation](VIDEO_GENERATION.md#cloud-acceptance-for-the-recommended-model) |
| 7 | Source search | your consent, `DRISHYAFORGE_CONTACT` | [finding sources](RESEARCH_DISCOVERY.md): run `df discover` and read every quote against its source |
| 8 | Benchmarks, resource limits, hosted readiness | ClamAV | CL-07 to CL-10, [hosted readiness](HOSTED_READINESS.md) |

Paid providers (model planner, frame review, stock keys, paid speech or video) stay untested unless the owner approves the cost. Client plugin installs and remote MCP with a real identity provider need those products. The full list of what needs outside verification or a decision is in the [completion matrix](ENGINE_COMPLETION_MATRIX.md#cannot-be-completed-without-outside-verification-or-the-owner).

## Lightweight commands

```bash
bash integrations/cloud/scripts/df-cloud-setup.sh --check-only
bash integrations/cloud/scripts/df-cloud-setup.sh --install
bash integrations/cloud/scripts/df-cloud-doctor.sh
node integrations/tooling/validate-packages.mjs
node integrations/tooling/package-plugins.mjs
```

`df-cloud-setup.sh` alone (`--check-only`) prints paths and validation without installing. `--install` runs `npm ci` and installs the MCP add-on from its lockfile; it does not download voice weights or a browser. `df-cloud-doctor.sh` checks Node 22.18+, git, engine/MCP entry points, dependencies, workspace writability, `.githooks` presence, plugin manifests and optional Docker/voice; it exits non-zero on required misses. `npm run doctor` is the full readiness report, and `npm run doctor -- --hosted` the one for [serving other people](HOSTED_READINESS.md).

## GitHub Codespaces and development container

`.devcontainer/devcontainer.json` builds the `base` stage of `integrations/cloud/Dockerfile` (a Node image pinned by version and digest, headless Chromium libraries and fonts, non-root user `dev`). `postCreateCommand` installs from the lockfiles and runs the doctor. `DRISHYAFORGE_WORKSPACE` is `/workspaces/.drishyaforge`, outside the repository but in the persistent `/workspaces` area; the npm cache uses a named Docker volume. Port 4317 (REST API) is forwarded.

In Codespaces, download results with `gh codespace cp` from `/workspaces/.drishyaforge/outputs/` and `integrations/dist/`. To run full acceptance, approve `npm run setup` explicitly inside the Codespace; it is not automatic.

Standalone container: `docker build -f integrations/cloud/Dockerfile -t drishyaforge .` copies the repository in, installs from the lockfiles and ends with the doctor; add `--build-arg WITH_BROWSER=1` before rendering and `--build-arg WITH_CLAMAV=1` for the scanner. CI builds the default image on every push and checks that it runs as an ordinary user. Nothing is published to a registry.

## Google Colab and Kaggle notebooks

`integrations/cloud/colab/drishyaforge_acceptance.ipynb` and `integrations/cloud/kaggle/drishyaforge_acceptance.ipynb` clone a configurable `DRISHYAFORGE_REF` (default `main`; pin a reviewed commit for acceptance), install from the lockfiles, run the doctor, validate and package the plugins, and archive `integrations/dist/` plus any outputs. Acceptance scenarios (`RUN_SCENARIOS`, written to `outputs/acceptance/results.json`) and benchmarks (`RUN_BENCHMARK`) are behind switches that start off.

- Colab: `USE_DRIVE = False` uses `/content/drishyaforge-workspace` (session-scoped); `True` mounts Drive at `/content/drive/MyDrive/drishyaforge-workspace` for cache persistence. Downloads use `google.colab.files.download`.
- Kaggle: `/kaggle/working` is saved as downloadable notebook output; `/kaggle/input` can supply acceptance media via `DRISHYAFORGE_IMPORT_ROOTS`.

Both notebooks check for Node 22.18+ first (set `INSTALL_NODE = True` to install it) and have separate cells for installing the renderer, planning, preview, status and final render, each behind a flag that starts off. Final approval is typed by a person in a terminal; a cell cannot do it, so without a terminal stop at the preview.

As shipped, neither notebook renders a video or downloads weights. Do not put secrets in notebook cells or share a notebook containing them.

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

## Benchmarks

```bash
npm run bench                                        # plan only
npm run bench -- --run --minutes 1,3,5,15            # renders: cloud only
npm run bench -- --run --formats landscape,portrait --voice
npm run bench -- compare baseline.json current.json  # exit 1 on a regression (more than 20 % worse)
```

Each length is rendered from nothing, again, after one changed line and after one changed shot, at 1080p. Results are written after every row to `outputs/bench/` with the commit, machine, stage times, processor time, peak memory, output and cache size, and the least free memory and disk seen. Child-process figures are sampled, so they are lower bounds. Compare only runs from the same kind of machine; `compare` says when they differ. The harness is tested with a fake renderer; no real benchmark has been run with it. Earlier figures for the episode renderer are in [LONGFORM_BENCHMARK.md](LONGFORM_BENCHMARK.md).

## Checks to run

One row per thing that only a real run can show. Add rows for new features under your area; write the result, commit and environment in the last column. Everything is NOT RUN until someone records it. The creative scenarios are in the [acceptance guide](ACCEPTANCE.md).

### Installation, cloud and performance

| Id | Check | Command or place | Must show | Result |
| --- | --- | --- | --- | --- |
| CL-01 | Clean install | [INSTALL.md](INSTALL.md) on Linux, macOS and Windows | doctor says ready; a preview renders | NOT RUN |
| CL-02 | Codespace | create one from the commit | opens as `dev`, doctor ready, persistent workspace survives a rebuild | NOT RUN |
| CL-03 | Container | `docker build --build-arg WITH_BROWSER=1`, then a preview | the headless browser starts and renders | NOT RUN |
| CL-04 | Colab | notebook, switches one at a time | setup, doctor, fixture scenario, download | NOT RUN |
| CL-05 | Kaggle | notebook, switches one at a time | the same, outputs in the Output tab | NOT RUN |
| CL-06 | Add-on upgrade | install add-ons, upgrade the engine | add-ons still load; doctor names one that is behind; the capture browser installs | NOT RUN |
| CL-07 | Voice add-on from the workspace | [VA-001.md](VA-001.md) after `setup --addon tts` | speech is produced and sounds right | NOT RUN |
| CL-08 | Benchmarks | `npm run bench -- --run` on two machines | every row completes; a rerun compares without regressions | NOT RUN |
| CL-09 | Hosted readiness | [HOSTED_READINESS.md](HOSTED_READINESS.md) with real ClamAV | passes when configured, fails with signatures removed; a real upload is scanned | NOT RUN |
| CL-10 | Resource limits | a container with a memory limit | concurrency follows the limit; no out-of-memory kill | NOT RUN |

## Safety

- Repository safety hooks in `.githooks/` are preserved; the container checks for them and never disables them.
- No secrets, provider credentials or tokens are stored in manifests, notebooks or workflow files.
- No workflow that renders runs on `push` or `pull_request`; CI installs, tests and builds the container only.
- Human approval still gates preview exports and publishing is disabled in the engine.
