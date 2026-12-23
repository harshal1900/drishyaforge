# Engine completion matrix

Baseline: `8105923362e2daea753d7e506dc3707dcac50487`; current integrated public main: `b232d0004345b17250fc8ae04223a7d1cf47da88`. Contract: `engine/contracts.mjs` `1.1.0` (schema 1, additive defaults).

The original per-ID audit text is not in this repository or in the Final Development Master Prompt, which groups IDs by section. Each row carries its section-level requirement; no narrower per-ID meaning is inferred. `original audit status` is `red/orange (section-level)` unless the master prompt names a regression item. `runtime` is NOT RUN for every row; acceptance has not started. Code status means source implementation and wiring, not proof of rendered media quality.

## §3 Core, project, output, validation

Requirement: One core for legacy and timeline; continuity bible; bound approvals; custom sizes; reframing and caption layout; render QA.

| ID | Original audit status | Code status | Source files and symbols | Connected entry point | Checks run | Runtime NOT RUN | Acceptance status | Remaining conditions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ENG-06 | red/orange (section-level) | open | | | | render, preview, legacy/timeline parity | not started | unified core adapter and migrations |
| ENG-09 | red/orange (section-level) | open | | | | continuity bible validation | not started | cast/wardrobe/chapter consistency |
| ENG-10 | red/orange (section-level) | partial | `engine/store.mjs`, `engine/contracts.mjs` `approvalBinding`/`approvalMatches` | `createEngine.approve`, `requestRender` | `npm test` 242 pass; typecheck | remote human approval, CSRF, stale binding | not started | bind exact output settings and artifact hashes; fail closed in remote mode |
| OUT-05 | red/orange (section-level) | partial | `engine/schema.mjs` `brief.export.sizes`, `src/timeline/plan.ts` | `sliceScene`, `Timeline.timelineMetadata` | `test/timeline.test.mjs`, `test/timelineEditing.test.mjs` | real render at custom sizes | not started | carry size/fps/aspect into joins, posters and cache keys |
| OUT-08 | red/orange (section-level) | partial | `src/timeline/boxes.ts`, `src/timeline/layout.ts` | layer boxes, caption layout | `test/media-layout.test.mjs`, `test/media-budget.test.mjs` | browser layout of Unicode/RTL/scaled layers | not started | content-aware reframing and deterministic font detection |
| OUT-09 | red/orange (section-level) | open | | | | post-render ffprobe QA | not started | structured version-bound QA report in actual render job |
| OUT-13 | red/orange (section-level) | partial | `engine/render/preflight.mjs`, `engine/output.mjs` | `requestRender`, `engine/cli.mjs` | `test/preflight.test.mjs`, `test/export-extras.test.mjs` | full export set | not started | MP4/H.264/AAC, SRT/VTT, stems, chapters, credits parity |

## §4 Genre production and editing

Requirement: Templates, storyboard, tutorials, footage editing, B-roll, product video, planner, research, review loop.

| ID | Original audit status | Code status | Source files and symbols | Connected entry point | Checks run | Runtime NOT RUN | Acceptance status | Remaining conditions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| VID-01 | red/orange (section-level) | partial | `engine/templates/index.mjs`, `engine/templates/builders.mjs` | `createProject`, `engine/ops.mjs` | `test/templates.test.mjs`, `test/creative.test.mjs` | template-driven storyboard | not started | genre/shot cadence and overrides |
| VID-02 | red/orange (section-level) | partial | `engine/brain/offline.mjs`, `engine/schema.mjs` `storyboard` | `engine/brain/index.mjs` | `test/brain.test.mjs` | multi-shot storyboard authoring | not started | shots per speech line, diff/cost preview |
| VID-03 | red/orange (section-level) | open | | | | Playwright capture integration | not started | user-authorized capture path, code fitting |
| VID-04 | red/orange (section-level) | open | | | | PDF/presentation ingestion | not started | safe conversion path and unsupported-type docs |
| VID-05 | red/orange (section-level) | partial | `engine/audio/cuts.mjs`, `engine/editing.mjs` | `engine/ops.mjs`, `engine/brain/editor.mjs` | `test/editing.test.mjs`, `test/timelineEditing.test.mjs` | transcript-aware footage edit | not started | word-safe cuts, source-to-edited time map |
| VID-06 | red/orange (section-level) | open | | | | B-roll ranking and insertion | not started | semantic query plan and rights alternatives |
| VID-07 | red/orange (section-level) | partial | `engine/templates/builders.mjs` | `generate` | `test/templates.test.mjs` | product/food marketing storyboard | not started | brand kit, hero/macro/action roles |
| VID-08 | red/orange (section-level) | partial | `engine/brain/index.mjs`, `engine/brain/router.mjs` | `plan`, `proposeEdit` | `test/brain.test.mjs`, `test/router.test.mjs` | live AI planner | not started | source research provenance and citations |
| VID-09 | red/orange (section-level) | open | | | | visual-frame adapter | not started | optional local analysis and explicit consent |
| VID-10 | red/orange (section-level) | open | | | | post-render QA review loop | not started | scoped edits and human acceptance |
| VID-11 | red/orange (section-level) | partial | `engine/brain/registry.mjs` | `capabilities` | `test/brain.test.mjs` | genre catalogue | not started | custom template registration and validation |
| EDT-09 | red/orange (section-level) | partial | `engine/narration-edit.mjs`, `engine/editing.mjs` | `engine/ops.mjs` | `test/narration-edit.test.mjs` | split/trim with speech | not started | implicit narration starts and cut boundaries |
| EDT-11 | red/orange (section-level) | partial | `engine/editing.mjs`, `src/timeline/motion.ts` | `engine/ops.mjs` | `test/editing.test.mjs` | smooth time remap | not started | continuous interpolation and pitch strategy |
| EDT-12 | red/orange (section-level) | partial | `engine/schema.mjs` `l.grading`/`l.blend`/`l.mask` | `src/timeline/Layers.tsx` | `npm test` | compositing and grading render | not started | vector masks, LUTs, stabilization/reframe |
| EDT-13 | red/orange (section-level) | partial | `engine/audio/cuts.mjs`, `engine/audio/plan.mjs` | `engine/audio/index.mjs` | `test/audio-planning.test.mjs` | segment audio continuity | not started | full source-to-edited audio alignment |
| EDT-14 | red/orange (section-level) | partial | `src/timeline/Layers.tsx`, `engine/schema.mjs` `l.zoom` | `sliceScene` | `test/timelineEditing.test.mjs` | regression render | not started | trim/reorder/freeze/split/crop/rotate/zoom/crossfades/PIP/kinetic type regression |
| EDT-16 | red/orange (section-level) | partial | `engine/audio/plan.mjs` | `mix` | `test/audio-planning.test.mjs` | beat-synced edit proposals | not started | local beat detector and markers |
| AI-09 | red/orange (section-level) | partial | `engine/brain/validate.mjs` | `engine/ops.mjs` | `test/brain.test.mjs` | validated ops | not started | research citations and claim/evidence map |
| AI-10 | red/orange (section-level) | partial | `engine/brain/router.mjs`, `engine/providers/budget.mjs` | `plan` | `test/router*.test.mjs` | cost/quality routing | not started | escalation and consent flow |
| AI-11 | red/orange (section-level) | partial | `engine/brain/context.mjs` | `plan` | `test/brain.test.mjs` | cached context | not started | research provenance |
| AI-12 | red/orange (section-level) | open | | | | frame analysis adapter | not started | minimization and external consent |
| AI-13 | red/orange (section-level) | open | | | | QA review loop | not started | configured capable model and scoped edits |

## §5 Characters and animation

Requirement: Arbitrary cast, rigs, actor motion, speaker state, mouth cues, sets, camera (ANI-16 is a regression item).

| ID | Original audit status | Code status | Source files and symbols | Connected entry point | Checks run | Runtime NOT RUN | Acceptance status | Remaining conditions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ANI-01 | red/orange (section-level) | partial | `engine/schema.mjs` `doc.cast`, `src/characters/Figure.tsx` | `validateDocument`, `sliceScene` | `npm test` | arbitrary cast rendering | not started | remove Pip/Moss-only assumptions from actors and planner |
| ANI-02 | red/orange (section-level) | open | | | | rig import/validation | not started | open rig format, sprite atlases, anchors, safe decode |
| ANI-03 | red/orange (section-level) | open | | | | reusable 2D rig runtime | not started | layered limbs, joint transforms, interpolation |
| ANI-04 | red/orange (section-level) | partial | `engine/schema.mjs` `scene.actions`, `src/timeline/motion.ts` | `sliceScene` | `npm test` | actor movement | not started | entry/exit, walk, sit, reach, point, gaze, props |
| ANI-05 | red/orange (section-level) | partial | `src/timeline/Layers.tsx`, `engine/schema.mjs` `scene.speakerId` | `sliceScene` | `test/templates.test.mjs` | speaker vs listener state | not started | independent reactions and overlapping/silence rules |
| ANI-06 | red/orange (section-level) | open | | | | speech-to-mouth cues | not started | phoneme-viseme alignment and exact timebase |
| ANI-07 | red/orange (section-level) | partial | `engine/schema.mjs` `scene.mouthCues`, `VISEME_SYLLABLES` | `validateDocument` | `test/word-timings.test.mjs` | mouth cue rendering | not started | actual aligned cues, approximate preview label |
| ANI-08 | red/orange (section-level) | open | | | | reusable sets and depth | not started | backgrounds, foreground, props, lighting layers |
| ANI-09 | red/orange (section-level) | partial | `engine/schema.mjs` `scene.camera`, `src/timeline/boxes.ts` | `sliceScene` | `test/media-budget.test.mjs` | virtual camera track | not started | wide/mid/close, pan/zoom/push, parallax, easing |
| ANI-10 | red/orange (section-level) | open | | | | shot/action schema | not started | scene actions independent of dialogue lines |
| ANI-11 | red/orange (section-level) | open | | | | scene/shot continuity | not started | actor/prop continuity across transitions |
| ANI-12 | red/orange (section-level) | open | | | | wardrobe and variant consistency | not started | validated cast/wardrobe variants |
| ANI-13 | red/orange (section-level) | open | | | | voice performance separation | not started | stable voice IDs and narrator separation |
| ANI-14 | red/orange (section-level) | open | | | | idle/breath/blink channels | not started | deterministic state transitions |
| ANI-15 | red/orange (section-level) | open | | | | prop contacts/interactions | not started | object anchors and action targets |
| ANI-17 | red/orange (section-level) | open | | | | layered composition | not started | depth/lighting consistency across shots |
| ANI-18 | red/orange (section-level) | open | | | | cinematic mode asset gating | not started | no placeholder stock backgrounds when assets absent |

## §6 Speech and sound

Requirement: Expressive and multilingual voice, transcription, alignment, no narration overrun, one mixer, processing, beats.

| ID | Original audit status | Code status | Source files and symbols | Connected entry point | Checks run | Runtime NOT RUN | Acceptance status | Remaining conditions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AUD-03 | red/orange (section-level) | partial | `engine/providers/speak.mjs`, `engine/providers/voice.mjs` | `narrate` | `test/providers.test.mjs` | expressive voice adapter | not started | capability negotiation; no volume-trick emotion claims |
| AUD-04 | red/orange (section-level) | partial | `engine/providers/voice.mjs` | `capabilities` | `test/providers.test.mjs` | multilingual voices | not started | document language by backend; no English-only silent fallback |
| AUD-05 | red/orange (section-level) | open | | | | forced alignment backend | not started | local/optional recognizer and aligner |
| AUD-06 | red/orange (section-level) | partial | `engine/media/transcript.mjs`, `engine/audio/word-timings.mjs` | `setTranscript`, `importTimings` | `test/word-timings.test.mjs`, `test/transcribe.test.mjs` | supplied timings | not started | per-word confidence and approximate markings |
| AUD-07 | red/orange (section-level) | partial | `engine/narration-layout.mjs` | `layoutNarration` | `test/narration-layout.test.mjs` | measured narration layout | not started | no silent truncation on hard targets |
| AUD-09 | red/orange (section-level) | partial | `engine/audio/plan.mjs` | `audioPlan` | `test/audio-planning.test.mjs` | separate controllable tracks | not started | `audio.tracks` wiring, ducking, fades, stems |
| AUD-10 | red/orange (section-level) | partial | `engine/audio/filters.mjs` | `filterCapabilities` | `test/audio-ducking.test.mjs` | FFmpeg processing | not started | negotiated filter detection and fallback |
| AUD-13 | red/orange (section-level) | partial | `scripts/lib/mix.mjs`, `engine/render/audio.mjs` | `mixAudio` | `test/audio-ducking.test.mjs` | unified mixer | not started | port direct-from-files rules; avoid double tracks |
| AUD-17 | red/orange (section-level) | partial | `engine/render/narration.mjs` | `narrate` | `test/line-cache.test.mjs` | per-line takes | not started | content hashes and independent regeneration |
| AUD-18 | red/orange (section-level) | partial | `engine/audio/plan.mjs` | `audioPlan` | `test/audio-planning.test.mjs` | loop/duck semantics | not started | exact AV timebase and cache by dependencies |
| AUD-19 | red/orange (section-level) | partial | `engine/audio/plan.mjs` | `audioPlan` | `test/audio-planning.test.mjs` | beat markers | not started | local beat detection adapter |
| AUD-20 | red/orange (section-level) | partial | `engine/render/audio.mjs` | `render` | `test/export-extras.test.mjs` | stems/normalization | not started | cache mixed stems by true dependencies |

## §7 Assets and rights

Requirement: Wikimedia, Freesound, music discovery, safe vector and rig import, catalogue, rights gates.

| ID | Original audit status | Code status | Source files and symbols | Connected entry point | Checks run | Runtime NOT RUN | Acceptance status | Remaining conditions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AST-05 | red/orange (section-level) | partial | `engine/assets/openverse.mjs`, `engine/providers/stock.mjs` | `searchAssets` | `test/stock-open.test.mjs` | free-first search | not started | connect planner to user assets, catalogue, then free sources |
| AST-06 | red/orange (section-level) | partial | `engine/assets/net.mjs`, `engine/assets/catalog.mjs` | `catalogue` | `test/catalog-tags.test.mjs` | catalogue/dedupe | not started | CLI/MCP tagging and expiry |
| AST-07 | red/orange (section-level) | partial | `engine/assets/svg.mjs`, `engine/assets/screen.mjs` | `importAsset` | `test/svg-import.test.mjs`, `test/screening.test.mjs` | SVG/vector/rig import | not started | rigs as validated data; resource budgets |
| AST-08 | red/orange (section-level) | partial | `engine/assets/rights.mjs`, `engine/providers/rights.mjs` | `setAssetRights`, `credits` | `test/assets.test.mjs` | rights gates | not started | final deliverable clearance from used assets |
| AST-09 | red/orange (section-level) | partial | `engine/assets/index.mjs`, `engine/providers/generators.mjs` | `generateAsset` | `test/media-providers.test.mjs` | provider adapters | not started | rights-aware music discovery path |
| AST-11 | red/orange (section-level) | partial | `engine/assets/net.mjs` | `fetch` | `test/assets.test.mjs` | safe downloads | not started | MIME/signature/redirect/DNS/hash verification |
| AST-14 | red/orange (section-level) | partial | `engine/store.mjs`, `engine/assets/catalog.mjs` | `importAsset` | `test/catalog-tags.test.mjs` | provenance metadata | not started | source page, creator, licence, attribution, modifications |
| AST-18 | red/orange (section-level) | partial | `engine/assets/rights.mjs` | `credits` | `test/assets.test.mjs` | credits export | not started | exact obligations and unknown-rights clearance |

## §8 Performance

Requirement: Bundle and audio cache, per-scene keys, locks, resource limits, resume, metrics, benchmarks (PERF-01..05,10 are regression items).

| ID | Original audit status | Code status | Source files and symbols | Connected entry point | Checks run | Runtime NOT RUN | Acceptance status | Remaining conditions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PERF-06 | red/orange (section-level) | partial | `engine/render/bundle.mjs`, `engine/render/cache.mjs` | `requestRender` | `test/render-cache.test.mjs` | cached bundle build | not started | lazy browser init, no stale publicDir assets |
| PERF-07 | red/orange (section-level) | partial | `engine/render/line-cache.mjs`, `engine/render/cache.mjs` | `sliceScene` | `test/line-cache.test.mjs`, `test/render-cache.test.mjs` | per-scene dependency keys | not started | include sizes, rigs, fonts, camera, captions, outgoing crossfade |
| PERF-08 | red/orange (section-level) | partial | `engine/render/lock.mjs`, `engine/jobs.mjs` | `startWorker` | `test/jobs.test.mjs`, `test/render-cache.test.mjs` | concurrent locks and recovery | not started | fix `updateJob` read-modify-write race |
| PERF-09 | red/orange (section-level) | partial | `engine/render/resources.mjs` | `render` | `test/media-budget.test.mjs` | resource-aware workers | not started | CPU/RAM/disk limits, cancellation, back-pressure |
| PERF-11 | red/orange (section-level) | partial | `engine/chapters.mjs`, `engine/render/heavy.mjs` | `render` | `test/timeline.test.mjs` | chapter and multi-format resume | not started | checkpoint/resume without holding frames in RAM |
| PERF-12 | red/orange (section-level) | partial | `engine/render/heavy.mjs` | `joinSegments` | `test/media.test.mjs` | stream-copy join | not started | stream compatibility and explicit re-encode fallback |
| PERF-13 | red/orange (section-level) | partial | `engine/jobs.mjs`, `engine/worker.mjs` | `getJob`, `listJobs` | `test/jobs.test.mjs` | stage metrics | not started | wall time, cache hit/miss, CPU/RSS/disk, cost counts |
| PERF-14 | red/orange (section-level) | open | | | | code-only benchmarks | not started | 1/3/5/15-minute benchmark harness |

## §9 Plugins and interoperability

Requirement: Package, Claude, ChatGPT/Codex, Gemini and generic plugins, remote MCP, parity registry.

| ID | Original audit status | Code status | Source files and symbols | Connected entry point | Checks run | Runtime NOT RUN | Acceptance status | Remaining conditions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| INT-11 | red/orange (section-level) | complete | `integrations/plugins/versions.json`, `integrations/tooling/*` | `validate-packages.mjs`, `package-plugins.mjs` | 6/6 lightweight tests; deterministic ZIPs; `unzip -t` OK | live client installs | not started | code-level only; no live install verified |
| INT-12 | red/orange (section-level) | complete | `.claude-plugin/marketplace.json`, `integrations/plugins/claude-code/*` | `claude plugin install` | `validate-packages.mjs` | Claude Code session | not started | live `claude plugin validate` pending |
| INT-13 | red/orange (section-level) | complete | `integrations/plugins/chatgpt/*`, `integrations/plugins/codex/*` | Agent Plugins manifests | `validate-packages.mjs` | ChatGPT/Codex session | not started | public directory needs remote MCP and partner allowlist |
| INT-14 | red/orange (section-level) | complete | `integrations/plugins/gemini/drishyaforge/*` | `gemini extensions install` | `validate-packages.mjs` | Gemini CLI session | not started | live extension load pending |
| INT-15 | red/orange (section-level) | complete | `integrations/plugins/mcp-client/*`, `integrations/plugins/shared/*` | stdio launcher | 34 parity checks | generic client connection | not started | live client pending |
| INT-16 | red/orange (section-level) | open | `mcp/server.mjs` (stdio only) | `npm run mcp` | `test/mcp.test.mjs` (SDK skipped) | authenticated remote MCP | not started | Streamable HTTP, OAuth protected resource, tenant isolation, fail-closed auth |

## §10 Cloud acceptance

Requirement: Headless setup, container, manual workflow, Colab and Kaggle notebooks.

| ID | Original audit status | Code status | Source files and symbols | Connected entry point | Checks run | Runtime NOT RUN | Acceptance status | Remaining conditions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CLD-02 | red/orange (section-level) | complete | `integrations/cloud/scripts/df-cloud-setup.sh`, `docs/CLOUD_ACCEPTANCE.md` | `--check-only`, `--install` | check-only passed; doctor diagnostic passed | full headless setup | not started | human approval for `npm run setup` |
| CLD-03 | red/orange (section-level) | complete | `.devcontainer/devcontainer.json`, `integrations/cloud/Dockerfile` | Codespaces / standalone container | config validation | container build | not started | container build and Codespaces launch pending |
| CLD-04 | red/orange (section-level) | complete | `integrations/cloud/workflows/acceptance.yml` | `workflow_dispatch` | workflow checks | manual workflow run | not started | opt-in media acceptance deferred |
| CLD-05 | red/orange (section-level) | complete | `integrations/cloud/colab/drishyaforge_acceptance.ipynb` | Colab cells | notebook JSON + code-cell checks | Colab execution | not started | human-approved run |
| CLD-06 | red/orange (section-level) | complete | `integrations/cloud/kaggle/drishyaforge_acceptance.ipynb` | Kaggle cells | notebook JSON + code-cell checks | Kaggle execution | not started | human-approved run |
| CLD-07 | red/orange (section-level) | complete | `.github/workflows/ci.yml` | push/PR lightweight; `workflow_dispatch` media | CI file inspection | GitHub Actions run | not started | no auto-render on ordinary pushes |
| CLD-08 | red/orange (section-level) | complete | `integrations/cloud/scripts/df-cloud-doctor.sh`, `scripts/doctor.mjs` | doctor | diagnostic run | full doctor with dependencies | not started | optional backend readiness reporting |
| CLD-09 | red/orange (section-level) | partial | `docs/CLOUD_ACCEPTANCE.md`, `integrations/cloud/README.md` | documentation | `npm test` docs check | platform quotas | not started | cloud agent workflow and portability limits |
| CLD-10 | red/orange (section-level) | partial | `docs/CLOUD_ACCEPTANCE.md` | documentation | `npm test` docs check | cloud acceptance | not started | deferred acceptance fixtures and transfer steps |

## §11 Safety and docs

Requirement: Screening, TTS advisories, setup and doctor, documentation.

| ID | Original audit status | Code status | Source files and symbols | Connected entry point | Checks run | Runtime NOT RUN | Acceptance status | Remaining conditions |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| SEC-06 | red/orange (section-level) | partial | `engine/assets/screen.mjs`, `tools/guard.mjs` | `deps.scan`, `guard` | `test/screening.test.mjs`, `test/upload-scan.test.mjs`, `test/guard.test.mjs` | ClamAV/strict scan | not started | pluggable scanner CLI, quarantine, remote fail-closed |
| SEC-07 | red/orange (section-level) | partial | `docs/PROVIDERS.md`, `engine/providers/budget.mjs` | provider consent | `test/providers.test.mjs`, `test/router-money.test.mjs` | real provider calls | not started | VA-001 advisory reconciliation and documented mitigations |
| SEC-10 | red/orange (section-level) | complete | `docs/PLUGIN_INSTALLATION.md`, `integrations/cloud/scripts/df-cloud-setup.sh`, `tools/guard.mjs` | installation, setup, guard | guard + validation + lightweight tests | live setup | not started | code-level docs and lightweight setup/doctor |
| SEC-11 | red/orange (section-level) | partial | `docs/ENGINE_COMPLETION_MATRIX.md`, `DEVELOPMENT_HANDOFF.md` | documentation | `test/docs.test.mjs` | independent review | not started | truthful README/STATUS/ROADMAP refresh and deferred test plan |
| SEC-12 | red/orange (section-level) | partial | `docs/OPENCODE_INTEGRATIONS_HANDOFF.md`, `docs/OPENCODE_INTEGRATIONS_LEDGER.md` | handoff/ledger | guard pre-commit | public directory submission | not started | portfolio-ready copy and submission checklist |

## Resume notes

- Contract `engine/contracts.mjs` `1.1.0` defines `migrateDocument`, `negotiate`, `approvalBinding`/`approvalMatches`, `dependencyKey`, `CAPABILITY_GROUPS` and additive schema fields (cast, sets, continuity, storyboard, research, timing, audio.tracks, scene camera/actions/mouthCues, layer motion/grading/blend/mask).
- Wave 1–2 workstreams own dedicated modules; lead owns `engine/schema.mjs`, `engine/contracts.mjs`, `engine/ops.mjs`, `engine/index.mjs`, `package.json`, this matrix and `DEVELOPMENT_HANDOFF.md`.
- Every row stays at its honest code status until actual connected source, negative paths and lightweight checks are inspected on integrated main. Runtime media and provider checks are NOT RUN by direction.
