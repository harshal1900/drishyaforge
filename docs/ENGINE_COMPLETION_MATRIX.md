# Engine completion matrix

Baseline: `8105923362e2daea753d7e506dc3707dcac50487` (2026-12-23). Integration branch: `engine-completion`.

The per-ID text of the original audit is not in this repository or in the development prompt, which groups IDs by section. Each row therefore carries its section requirement; do not infer a narrower meaning for an ID.

Code status: open (not yet checked against the code), partial, complete, conditional, blocked. Runtime is NOT RUN for every row, and acceptance is not started.

## Rules for parallel work

- `engine/schema.mjs`, `engine/ops.mjs`, `engine/index.mjs` and `package.json` belong to the lead. Workers add modules and list the hooks they need.
- New project data is optional and additive, so existing projects load unchanged.
- Mock or unit checks only: no media, network, provider, browser or installs.

## §3 Core, project, output, validation

Requirement: One core for legacy and timeline; continuity bible; bound approvals; custom sizes; reframing and caption layout; render QA.

| ID | Code | Files and entry point | Checks run | Remaining |
| --- | --- | --- | --- | --- |
| ENG-06 | open | | | |
| ENG-09 | open | | | |
| ENG-10 | open | | | |
| OUT-05 | open | | | |
| OUT-08 | open | | | |
| OUT-09 | open | | | |
| OUT-13 | open | | | |

## §4 Genre production and editing

Requirement: Templates, storyboard, tutorials, footage editing, B-roll, product video, planner, research, review loop.

| ID | Code | Files and entry point | Checks run | Remaining |
| --- | --- | --- | --- | --- |
| VID-01 | open | | | |
| VID-02 | open | | | |
| VID-03 | open | | | |
| VID-04 | open | | | |
| VID-05 | open | | | |
| VID-06 | open | | | |
| VID-07 | open | | | |
| VID-08 | open | | | |
| VID-09 | open | | | |
| VID-10 | open | | | |
| VID-11 | open | | | |
| EDT-09 | open | | | |
| EDT-11 | open | | | |
| EDT-12 | open | | | |
| EDT-13 | open | | | |
| EDT-14 | open | | | |
| EDT-16 | open | | | |
| AI-09 | open | | | |
| AI-10 | open | | | |
| AI-11 | open | | | |
| AI-12 | open | | | |
| AI-13 | open | | | |

## §5 Characters and animation

Requirement: Arbitrary cast, rigs, actor motion, speaker state, mouth cues, sets, camera (ANI-16 is a regression item).

| ID | Code | Files and entry point | Checks run | Remaining |
| --- | --- | --- | --- | --- |
| ANI-01 | open | | | |
| ANI-02 | open | | | |
| ANI-03 | open | | | |
| ANI-04 | open | | | |
| ANI-05 | open | | | |
| ANI-06 | open | | | |
| ANI-07 | open | | | |
| ANI-08 | open | | | |
| ANI-09 | open | | | |
| ANI-10 | open | | | |
| ANI-11 | open | | | |
| ANI-12 | open | | | |
| ANI-13 | open | | | |
| ANI-14 | open | | | |
| ANI-15 | open | | | |
| ANI-17 | open | | | |
| ANI-18 | open | | | |

## §6 Speech and sound

Requirement: Expressive and multilingual voice, transcription, alignment, no narration overrun, one mixer, processing, beats.

| ID | Code | Files and entry point | Checks run | Remaining |
| --- | --- | --- | --- | --- |
| AUD-03 | open | | | |
| AUD-04 | open | | | |
| AUD-05 | open | | | |
| AUD-06 | open | | | |
| AUD-07 | open | | | |
| AUD-09 | open | | | |
| AUD-10 | open | | | |
| AUD-13 | open | | | |
| AUD-17 | open | | | |
| AUD-18 | open | | | |
| AUD-19 | open | | | |
| AUD-20 | open | | | |

## §7 Assets and rights

Requirement: Wikimedia, Freesound, music discovery, safe vector and rig import, catalogue, rights gates.

| ID | Code | Files and entry point | Checks run | Remaining |
| --- | --- | --- | --- | --- |
| AST-05 | open | | | |
| AST-06 | open | | | |
| AST-07 | open | | | |
| AST-08 | open | | | |
| AST-09 | open | | | |
| AST-11 | open | | | |
| AST-14 | open | | | |
| AST-18 | open | | | |

## §8 Performance

Requirement: Bundle and audio cache, per-scene keys, locks, resource limits, resume, metrics, benchmarks (PERF-01..05,10 are regression items).

| ID | Code | Files and entry point | Checks run | Remaining |
| --- | --- | --- | --- | --- |
| PERF-06 | open | | | |
| PERF-07 | open | | | |
| PERF-08 | open | | | |
| PERF-09 | open | | | |
| PERF-11 | open | | | |
| PERF-12 | open | | | |
| PERF-13 | open | | | |
| PERF-14 | open | | | |

## §9 Plugins and interoperability

Requirement: Package, Claude, ChatGPT/Codex, Gemini and generic plugins, remote MCP, parity registry.

| ID | Code | Files and entry point | Checks run | Remaining |
| --- | --- | --- | --- | --- |
| INT-11 | open | | | |
| INT-12 | open | | | |
| INT-13 | open | | | |
| INT-14 | open | | | |
| INT-15 | open | | | |
| INT-16 | open | | | |

## §10 Cloud acceptance

Requirement: Headless setup, container, manual workflow, Colab and Kaggle notebooks.

| ID | Code | Files and entry point | Checks run | Remaining |
| --- | --- | --- | --- | --- |
| CLD-02 | open | | | |
| CLD-03 | open | | | |
| CLD-04 | open | | | |
| CLD-05 | open | | | |
| CLD-06 | open | | | |
| CLD-07 | open | | | |
| CLD-08 | open | | | |
| CLD-09 | open | | | |
| CLD-10 | open | | | |

## §11 Safety and docs

Requirement: Screening, TTS advisories, setup and doctor, documentation.

| ID | Code | Files and entry point | Checks run | Remaining |
| --- | --- | --- | --- | --- |
| SEC-06 | open | | | |
| SEC-07 | open | | | |
| SEC-10 | open | | | |
| SEC-11 | open | | | |
| SEC-12 | open | | | |

## Resume notes (2026-12-23)

Merged on `engine-completion`, mock tests only, no independent review yet. Rows above stay "open" until each ID is checked against the integrated code.

- §3 and §8: custom frame sizes in scene slices and cache keys; cached bundle, sound and posters; narration lock; CPU and memory limits; stage metrics.
- §6: measured-narration layout; split, trim and cut keep narration (trim needs `allowRemoval` to drop words); per-line narration cache; timing-file import; approximate mouth cues.
- §7 and §11: Wikimedia Commons and Freesound adapters (API shapes unverified); strict SVG cleaner (path import only); optional ClamAV; catalogue tags and duplicate merge.

Known gaps: preview scaling of some custom sizes gives odd pixel sides; `updateJob` has a read-modify-write race; `engine/index.mjs` does not export the new timing helpers; `brief.narration.hardTargetSeconds` is not validated; timings are not stored or rendered; the direct-from-files mix is not ported; catalogue tagging is not in CLI or MCP.

Not started: §4 genres and editing, §5 characters and animation, §9 plugins and remote MCP, §10 cloud, most of §6, §7 and §11, documentation updates, independent review.
