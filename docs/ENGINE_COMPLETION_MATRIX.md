# Engine completion matrix

First read from the code at `3c3c314`, updated after the third round (2026-12-23), against §3–§11 of the Final Development Master Prompt. The original per-ID audit text is not available, and the prompt states requirements per section, not per ID. So each section lists its IDs as **not individually mappable** and tracks them by the prompt's bullets. Unless marked as a retained regression item, a section's original audit status is red/orange (section-level only).

**Status:** complete = code, a real caller and a mock or unit test; partial; missing; conditional (needs an external service or platform the code cannot provide); blocked. "Complete" is about source and wiring only. **NOT RUN** marks what needs a real runtime, provider, browser or FFmpeg. Acceptance has not started for any row.

Short names: `E` = `engine/index.mjs` `createEngine`, reached by `engine/cli.mjs`, `mcp/tools.mjs` and the REST API (`api/api.mjs`, `api/editorial.mjs`); `render` = `engine/render/index.mjs` `render`, run by `engine/worker.mjs`.

## §3 Core, project, output, validation

IDs (not individually mappable): ENG-06, ENG-09, ENG-10, OUT-05, OUT-08, OUT-09, OUT-13.

| Requirement bullet | Status | Source and symbols | Entry point | Tests | Remaining | Acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| One core for legacy episodes and timeline; versioned migrations; edit/propose/apply/diff/restore | partial | `engine/store.mjs` `openStore`; `engine/ops.mjs` `applyOps`, `diffDocuments`; `engine/contracts.mjs` `migrateDocument`; `engine/legacy.mjs`, `engine/legacy-layer.mjs`, `src/timeline/Legacy.tsx`, CLI `episode`; `test/legacy.test.mjs` | `E` | `test/editing.test.mjs`, `test/integration.test.mjs` | Converted scenes are drawn by the legacy templates (looks, backgrounds, figures, settings, progress bar, speaker names and pronunciations carry over); captions show a line at a time, not the legacy phrases; lines without a recorded take move mouths in a plain pattern; drawing is not yet verified on rendered media; `scripts/video.mjs` remains a separate path, kept on purpose | not started |
| Authored continuity bible, validated and linked to shots | complete | `engine/chapters.mjs` `chapterManifest` only lists what recurs; `engine/continuity.mjs` on CLI/REST/MCP, blocks finals; `test/continuity.test.mjs` | `render` | `test/export-extras.test.mjs` | Per-scene wardrobe is not renderable (reported as a mismatch) | not started |
| Human approvals bound to revision, content and output settings; fail closed remotely; no self-approval | complete | `engine/store.mjs` `approve`; `engine/editorial-approval.mjs` `approveStoryboard`; `api/api.mjs` approvals route; `api/server.mjs` `configure`; bound per format to revision, hash, size and fps; storyboard approval required for finals; `test/render-approval.test.mjs` | CLI `approve`, REST | `test/api.test.mjs`, `test/integration.test.mjs` | Approvals without a binding fail closed; runtime NOT RUN | not started. Review: a storyboard approval now goes stale when sets, cast, camera or staging change; it is reported, not enforced |
| Custom dimensions reach segments, cache keys and manifest | complete | `src/timeline/plan.ts` `sliceScene`; `engine/output.mjs` `canvasSize`, `outputSettings` | `render` | `test/export-extras.test.mjs`, `test/render-cache.test.mjs` | Real frames at custom sizes NOT RUN | not started |
| Content-aware reframing, safe areas, caption overlap, wrapping, Unicode and RTL fonts | partial | `src/timeline/layout.ts` `reframe`, `mediaGeometry`; `src/timeline/boxes.ts`; `framing_propose`, CLI `frame`, REST `/framing`; `test/framing.test.mjs`; RTL direction and Unicode widths; Chinese, Japanese and Korean line breaking and joining (`engine/text-break.mjs`, `test/cjk-wrap.test.mjs`); `layout_get` reports caption lines, text overflow, safe-edge and caption overlap | `render`, `layout_get` | `test/media-layout.test.mjs`, `test/timelineEditing.test.mjs` | No local subject detector (boxes are supplied); no bundled RTL or CJK fonts; line widths are estimates; browser layout NOT RUN | not started |
| Post-render QA report bound to revision | complete | `engine/render/qa.mjs` `inspectRender`; CLI `qa`, REST `.../qa`, MCP `job_qa`; `test/job-qa.test.mjs` | `render` writes `qa.json` | `test/render-qa.test.mjs` | Real ffprobe NOT RUN | not started |
| Export set: MP4, SRT/VTT, transcript, stems, posters, credits, chapters, manifest | complete | `render`; `engine/render/chapter-marks.mjs` `chapterMarks` | `E` `requestRender` | `test/render-jobs.test.mjs`, `test/export-extras.test.mjs` | Real encode NOT RUN | not started |

## §4 Genre production and editing

IDs (not individually mappable): VID-01–VID-11, EDT-09, EDT-11, EDT-12, EDT-13, EDT-14, EDT-16, AI-09–AI-13.

| Requirement bullet | Status | Source and symbols | Entry point | Tests | Remaining | Acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| Editable genre templates with overrides and custom registration | complete | `engine/templates/index.mjs` `buildFromTemplate`, `listTemplates`; `engine/templates/registry.mjs` `checkTemplate` | `template_propose`, CLI `template` | `test/templates.test.mjs`, `test/creative.test.mjs` | Look unreviewed | not started |
| Brief and storyboard with shots and cues, review and targeted revision | complete | `engine/editorial-storyboard.mjs` `planStoryboard`, `cueList`; `engine/editorial-revision.mjs` `proposeRevision`; `engine/ops.mjs` `setStoryboard` | `E` | `test/editorial-storyboard.test.mjs`, `test/editorial-revision.test.mjs` | Live model NOT RUN | not started |
| Technical tutorials from real captures; presentation/PDF intake | partial | `engine/intake-capture.mjs` `planCapture`, `planFromCapture`; `engine/intake-slides.mjs` `readPresentation`, `planSlides`; `engine/media/slide-pages.mjs` `renderPdfPages` | `capture_plan`, `slides_propose`, CLI `slidePages` | `test/intake.test.mjs`, `test/slide-pages.test.mjs` | PDF page pictures need the user's own `pdftoppm` (external, NOT RUN); other formats are exported to PDF first. Capture run (`capture/capture.mjs`) NOT RUN | not started |
| Existing footage: word-safe cuts, source-to-edited time map, split/trim with speech | partial | `engine/audio/cuts.mjs` `proposeCutOps`; `engine/timing.mjs` `sourceTimeMap`; `engine/narration-edit.mjs` `splitNarration`, `trimNarration`, `cutNarration` (recordings are divided at measured word gaps); recorded narration lines are divided at measured word gaps of their transcript (`in`/`out`), in split, trim and jump cuts | `cuts_propose`, `timemap_get` | `test/editing.test.mjs`, `test/narration-edit.test.mjs`, `test/narration-recorded.test.mjs`, `test/narration-recorded.test.mjs` | Recordings without measured word timings are not divided; cut-point audio and preview unverified on media (NOT RUN) | not started |
| Smooth time remap with pitch strategy | complete | `engine/ops.mjs` `speedRamp`; continuous `layer.ramp`; `test/speed-ramp.test.mjs` | `edit_apply` | `test/editing.test.mjs` | Sound is atempo pieces with pitch kept; ramped clips refuse `cutSourceRanges`; FFmpeg NOT RUN | not started |
| Masks, blend, adjustable grading, stabilisation | partial | `engine/schema.mjs` accepts `grading`, `blend`, `mask` objects; `src/timeline/Layers.tsx` draws `colorGrade` presets and circle/rounded masks; grading, blend, vector masks drawn; `test/layer-effects.test.mjs` | `render` | `test/timelineEditing.test.mjs` | Stabilisation is translation-only (the logged rotation convention could not be established without a full ffmpeg); LUT and motion analysis need the user's full ffmpeg (external); picture NOT RUN | not started |
| Regression: trim, reorder, freeze, split, crop, rotate, zoom, crossfades, PIP, kinetic type | complete | `engine/ops.mjs` `applyOps`; `src/timeline/Timeline.tsx` | `E` | `test/timelineEditing.test.mjs`, `test/timeline.test.mjs` | Picture NOT RUN | not started |
| Intelligent B-roll without silent placeholders | complete | `engine/editorial-broll.mjs` `planBroll` | `broll_plan` | `test/editorial-research.test.mjs` | Held material only | not started |
| Product/food marketing and variants | partial | `engine/templates/builders.mjs` `BUILDERS`; `engine/editorial-variants.mjs` `planVariant` | `variant_propose` | `test/templates.test.mjs`, `test/editorial-review.test.mjs` | Synthetic food motion is conditional on a video provider | not started |
| AI planner over validated operations; routing, budgets, consent | complete | `engine/brain/index.mjs` `planRequest`; `engine/brain/router.mjs` `createRouter`; spending caps in `engine/providers/budget.mjs` | `plan_request`, CLI `plan` | `test/brain.test.mjs`, `test/router.test.mjs`, `test/router-money.test.mjs`, `test/provider-budget.test.mjs` | Real models NOT RUN | not started |
| Source research with claim/evidence mapping | complete | `engine/editorial-research.mjs` `checkResearch`, `checkDocumentClaims`; `fetch` / `--fetch` | `research_check` | `test/editorial-research.test.mjs` | Fetches sources a person names (safeFetch); it does not search for them; live fetch NOT RUN | not started |
| Visual-frame analysis and post-render review loop | complete | `engine/editorial-review.mjs` `reviewRender`, `analyseFootage`, `ffmpegSampler`, `modelAnalyser`; CLI `--analyse`, REST, MCP with consent, price and budget checks | `footage_review`, `footage_analyse` | `test/editorial-review.test.mjs`, `test/provider-budget.test.mjs` | No real model, FFmpeg or render run; model, daily, project and token caps applied; hosted and remote callers refused | not started |

## §5 Characters and animation

IDs (not individually mappable): ANI-01–ANI-15, ANI-17, ANI-18. ANI-16 is a retained regression item whose per-ID text is also unavailable.

| Requirement bullet | Status | Source and symbols | Entry point | Tests | Remaining | Acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| Arbitrary cast; unknown actors fail | complete | `engine/rig.mjs` `resolveActor`, `castProblems`; `engine/ops.mjs` `setCast` | `engine/schema.mjs` `validateDocument` | `test/rig.test.mjs`, `test/second-draft.test.mjs` | `pip`/`moss` remain the legacy default without a cast | not started |
| 2D rig renderer, open data-only format, safe import | complete | `engine/rig.mjs` `validateRig`; `engine/rig-import.mjs` `importRig`; `engine/rig-pose.mjs` `solvePose`; `src/characters/Rig.tsx`, `src/characters/Actor.tsx` | `rig_propose`, `render` | `test/rig.test.mjs`, `test/rig-pose.test.mjs` | Picture NOT RUN | not started |
| Actor movement, gestures, idle/blink, anchors, props | complete | `engine/rig-pose.mjs` `actorState`, `propState`, `blinkAt`; `engine/rig.mjs` `ACTION_TYPES` | `render` | `test/rig-actions.test.mjs` | 2D only; motion quality NOT RUN | not started |
| Speaker separate from narrator; speech-driven mouth cues | complete | `engine/rig-pose.mjs` `speakersAt`, `mouthAt`; `engine/rig-mouth.mjs` `projectMouthCues`; aligner phones time the cues; `test/rig-mouth.test.mjs` | `mouth_cues_propose` | `test/rig-mouth.test.mjs` | Needs a saved recording and an installed aligner (external); TTS lines are not aligned; word-only timing is marked approximate | not started |
| Sets, layers, lights, virtual camera, continuity, no placeholder in final | complete | `engine/rig-stage.mjs` `setFor`, `cinematicProblems`; `engine/rig-pose.mjs` `cameraAt`, `carriedState`; `engine/ops.mjs` `setSets` | `src/timeline/Timeline.tsx` | `test/rig-stage.test.mjs`, `test/rig-actions.test.mjs` | Parallax and compositing NOT RUN | not started |
| Generic tests for "The Second Draft of Morning" | complete | `test/second-draft.test.mjs` (spec, no story-specific code) | tests | `test/second-draft.test.mjs` | Acceptance render NOT RUN | not started |

## §6 Speech and sound

IDs (not individually mappable): AUD-03–AUD-07, AUD-09, AUD-10, AUD-13, AUD-17–AUD-20.

| Requirement bullet | Status | Source and symbols | Entry point | Tests | Remaining | Acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| Voice capability negotiation; an expressive local/free adapter | complete | `engine/providers/piper.mjs` `piperSpeech`; `engine/providers/voice.mjs` `voiceChain`; `engine/providers/speak.mjs` `createSpeaker`; `addNarration` → `createSpeaker`; `test/audio-voice-chain.test.mjs` | `render` via `engine/render/narration.mjs` `addNarration` | `test/voice-negotiation.test.mjs`, `test/media-providers.test.mjs` | Runtime NOT RUN; needs a user-installed Piper model or enabled provider module (external) | not started |
| Multilingual voice and captions without silent English fallback | complete | `engine/audio/language.mjs` `lineLanguage`, `spokenText`; `capabilities.voiceLanguages` | `addNarration` | `test/narration-language.test.mjs` | Hindi/Gujarati need a configured backend (external); runtime NOT RUN | not started |
| Local transcription and forced alignment; supplied timings | complete | `engine/audio/recognisers.mjs` `whisperCpp`, `mfaAligner`, `localSpeechFromEnv`; `engine/audio/word-timings.mjs` `parseTimings`, `alignWords`; `engine/audio/analyse.mjs` on CLI/REST/MCP; `test/audio-analyse.test.mjs` | `line_align` (supplied timings only) | `test/speech-local.test.mjs`, `test/word-timings.test.mjs` | whisper.cpp and MFA are user-installed (external), NOT RUN; refused on hosted REST and remote MCP | not started |
| Per-line takes by content hash | complete | `engine/render/line-cache.mjs` `openLineCache`; `engine/providers/speak.mjs` | `addNarration` | `test/line-cache.test.mjs` | — | not started |
| No narration overrun; no silent truncation | complete | `engine/narration-layout.mjs` `layoutNarration` | `render` | `test/narration-layout.test.mjs` | Measured with real audio NOT RUN | not started |
| Separate tracks, ducking, fades, stems, processing | complete | `engine/audio/plan.mjs` `planMix`; `engine/audio/ffmpeg-mix.mjs` `ffmpegMixArgs`; `engine/audio/filters.mjs` `processingChain`; `addTrack`/`updateTrack`/`removeTrack`, detected filters, track stems; `test/render-final.test.mjs` | `render` (every render uses this mixer) | `test/ffmpeg-mix.test.mjs`, `test/audio-ducking.test.mjs` | FFmpeg NOT RUN | not started |
| Beat detection, markers, beat-synced proposals | complete | `engine/audio/beats.mjs` `detectBeats`; `engine/audio/beat-edit.mjs` `proposeBeatEdits`, `cueMusic`; `setBeats` and beat tools on all surfaces | none | `test/speech-local.test.mjs`, `test/beat-edit.test.mjs` | Detection on real audio NOT RUN | not started |
| One shared render-time mixer, including legacy rules | complete | `engine/audio/ffmpeg-mix.mjs` `ffmpegMixArgs` for `planMix` and `engine/audio/soundtrack-plan.mjs` `planSoundtrack`; `engine/audio/ffmpeg-command.mjs` `runMix` | `render`, `npm run video` (`scripts/soundtrack.mjs`), `scripts/chunks.mjs` | `test/audio-unified.test.mjs`, `test/ffmpeg-mix.test.mjs`, `test/audio-ducking.test.mjs` | Verified at plan and argument level only; FFmpeg NOT RUN, nothing listened to | not started |

## §7 Assets and rights

IDs (not individually mappable): AST-05–AST-09, AST-11, AST-14, AST-18.

| Requirement bullet | Status | Source and symbols | Entry point | Tests | Remaining | Acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| Openverse, Pexels, Pixabay, Wikimedia, Freesound discovery and import | complete | `engine/providers/stock.mjs` `wikimedia`, `freesound`; `engine/providers/index.mjs` `createMediaService` | `media_search`, `media_add` | `test/stock-open.test.mjs`, `test/media-providers.test.mjs` | Real APIs NOT RUN; keys conditional | not started |
| Rights-aware music path; no scraping; cleared import | complete | `engine/assets/sound.mjs` `findSound`, `clearedImport` | `sound_find`, CLI `clearedImport` | `test/asset-sound-data.test.mjs` | No SoundCloud adapter (cleared import is the fallback) | not started |
| Safe import of media, fonts, SVG, atlases | complete | `engine/assets/svg.mjs` `sanitizeSvg`; `engine/media/probe.mjs` `sniff`; `engine/assets/net.mjs` `safeFetch`; `engine/assets/data.mjs` `checkFont`, `checkAtlas`; font and atlas checks at import; `test/asset-import.test.mjs` | `E` `importAsset` | `test/svg-import.test.mjs`, `test/upload-scan.test.mjs` | Real decoding NOT RUN | not started |
| Persistent catalogue: populate, dedupe, search, expiry, deletion | complete | `engine/assets/catalog.mjs` `openCatalog`; `engine/assets/discovery.mjs` `planAssets`; imports fill it; `test/asset-catalog.test.mjs` | `assets_plan`, CLI `catalog` | `test/catalog-tags.test.mjs`, `test/asset-discovery.test.mjs` | No shared catalogue for tenants; derived assets are not catalogued. Declaring the same bytes again only tightens rights | not started |
| Licence gates and provenance on final deliverables; credits and obligations | complete | `engine/assets/gate.mjs` `assertDeliverable`, `deliverableReport`, `obligationsText`; `engine/assets/rights.mjs` `normalizeRights`; rig and voice rights, person-only consent, `rights-report.json`; `test/asset-rights-report.test.mjs` | `render` (final), `deliverable_report` | `test/asset-gate.test.mjs`, `test/assets.test.mjs` | A declaration, not proof; cloned voices are declared, not detected | not started |

## §8 Performance

IDs (not individually mappable): PERF-06–PERF-09, PERF-11–PERF-14. Retained regression items: PERF-01–05, 10.

| Requirement bullet | Status | Source and symbols | Entry point | Tests | Remaining | Acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| Persisted bundle; lazy browser; cached requests start none | complete | `engine/render/bundle.mjs` `prepareBundle`, `bundleKey`; `render` `draw` | `engine/render/heavy.mjs` `createRenderer` | `test/render-cache.test.mjs` | Real bundling NOT RUN | not started |
| Per-scene dependency keys, locks, atomic writes, recovery | complete | `engine/render/cache.mjs` `segmentKey`, `pin`; `engine/render/lock.mjs` `acquire`; `engine/jobs.mjs` `updateJob` | `render`, `engine/worker.mjs` | `test/render-cache.test.mjs`, `test/render-jobs.test.mjs` | — | not started |
| Resource-bounded concurrency, cancellation, resume, cache quota | complete | `engine/render/resources.mjs` `defaultConcurrency`; `engine/jobs.mjs` `resumeJob`; `engine/render/cache.mjs` `pruneCache`; `engine/limits.mjs`, retries use `resumeJob`; `test/limits.test.mjs`, `test/render-resume.test.mjs` | `job_retry` | `test/render-jobs.test.mjs` | Quotas are not atomic or enforced mid-write; quarantined files count against a hosted quota with no hosted purge; a killed derive leaves cache files; hosted REST must pass `limits` | not started |
| Stream-copy join with compatibility check and re-encode fallback | complete | `render` concat join; ffprobe check and re-encode fallback; `test/render-streams.test.mjs` | `render` | `test/timeline.test.mjs` | FFmpeg/ffprobe NOT RUN | not started |
| Stage metrics and benchmarks for 1/3/5/15 minutes | partial | `engine/render/resources.mjs` `stopwatch`; `scripts/bench/timeline-bench.mjs` `runBench`; `test/render-metrics.test.mjs`; `providerUsage` (project) and `jobUsage` (one render); child processor time and memory sampled on Linux (`/proc`), macOS (`ps`) and Windows (PowerShell CIM), `test/process-tree.test.mjs` | `manifest.json`; script with `--run` | `test/render-cache.test.mjs` | Sampled figures are lower bounds; Windows and Linux samplers tested on fixtures only; benchmarks NOT RUN | not started |

## §9 Plugins and interoperability

IDs (not individually mappable): INT-11–INT-16. Retained: CLI, API, MCP, AGENTS.md, SKILL.md.

| Requirement bullet | Status | Source and symbols | Entry point | Tests | Remaining | Acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| Core package: exports, bin, safe pack, allowlist | complete | `package.json` `exports`; exports, bin, allowlist, `api/client.mjs`; `test/package.test.mjs`, `test/client.test.mjs` | — | `integrations/tooling/test-packages.test.mjs` | Still private; a tarball install cannot render, inspect layout or propose mouth cues (TypeScript sources) | not started |
| Claude, ChatGPT/Codex, Gemini and generic packages | complete | `integrations/tooling/package-plugins.mjs`, `integrations/tooling/validate-packages.mjs`; `integrations/plugins/`; `.claude-plugin/marketplace.json` | packaging scripts, CI | `integrations/tooling/test-packages.test.mjs` | Client installs NOT RUN; directory listing conditional | not started |
| Authenticated remote MCP over Streamable HTTP with tenant isolation | complete | `mcp/http.mjs` `createMcpHttpServer`, `configureHttp`; `mcp/auth.mjs` `createVerifier`; `mcp/remote-tools.mjs` `remoteTools`; `mcp/serve-http.mjs` `createHttpApp` | `npm run mcp:http` | `test/mcp-http.test.mjs`, `test/signed-links.test.mjs` | Real identity provider and client NOT RUN; no per-tenant provider billing | not started |
| One capability registry across interfaces | complete | `api/parity.mjs` `CAPABILITIES` | tests | `test/parity.test.mjs` | Remaining omissions are deliberate and each has its reason in the registry (person-only acts, local files) | not started |
| Skill names every operation | complete | `skills/drishyaforge/SKILL.md`, `skills/drishyaforge/references/data-contract.md` | skill | `test/integration.test.mjs` | **Test fails at this commit**: newer operations such as `setCast` are missing from the skill | None in the mock check |

## §10 Cloud acceptance

IDs (not individually mappable): CLD-02–CLD-10.

| Requirement bullet | Status | Source and symbols | Entry point | Tests | Remaining | Acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| Headless setup, doctor, container, devcontainer | partial | `integrations/cloud/scripts/df-cloud-setup.sh`, `integrations/cloud/scripts/df-cloud-doctor.sh`, `integrations/cloud/Dockerfile`, `.devcontainer/devcontainer.json`; `test/cloud.test.mjs` | manual | none | Static tests only; container and script builds NOT RUN | not started |
| Manual workflow with chosen scenario and format; cheap CI only on push | complete | `.github/workflows/ci.yml`; `.github/workflows/acceptance.yml` (manual, media off by default) | `ci.yml` dispatch | none | Never dispatched; NOT RUN | not started |
| Colab and Kaggle notebooks; generic cloud agent workflow | partial | `integrations/cloud/colab/drishyaforge_acceptance.ipynb`, `integrations/cloud/kaggle/drishyaforge_acceptance.ipynb`; `docs/CLOUD_ACCEPTANCE.md`; `test/cloud.test.mjs` | user-run cells | `test/docs.test.mjs` (links only) | Execution NOT RUN | not started |

## §11 Safety and docs

IDs (not individually mappable): SEC-06, SEC-07, SEC-10–SEC-12.

| Requirement bullet | Status | Source and symbols | Entry point | Tests | Remaining | Acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| Pluggable scanning, fail closed, signatures, safe decode | complete | `engine/assets/screen.mjs` `screeningFromEnv`, `clamavScan`; `engine/store.mjs` `importAsset`; quarantine; remote imports fail closed without a scanner; `test/asset-import.test.mjs`; hosted REST and remote MCP refuse an engine that does not require scanning | `E` `importAsset` | `test/screening.test.mjs`, `test/upload-scan.test.mjs` | ClamAV optional and NOT RUN | not started |
| VA-001 TTS dependency advisories | partial | `tts/package.json` overrides; `docs/VA-001.md`; `test/lockfiles.test.mjs` | `npm ci --prefix tts` | none | Needs installs to remediate and verify | not started |
| Setup and doctor with feature flags and readiness | complete | `scripts/setup.mjs`, `scripts/doctor.mjs`; `test/readiness.test.mjs` | `npm run setup`, `npm run doctor` | none | Real setup NOT RUN | not started |
| Truthful docs, licences, acceptance plan, showcase copy | complete | `docs/`, `THIRD_PARTY_NOTICES.md`, `CHANGELOG.md`; README, STATUS, ROADMAP, ACCEPTANCE | documentation | `test/docs.test.mjs` | Review by the owner | not started |

## Retained green capabilities: regression evidence

| Capability | Tests | Run NOT RUN |
| --- | --- | --- |
| Formats, cache, resume, exports, jobs | `test/render-cache.test.mjs`, `test/render-jobs.test.mjs`, `test/export-extras.test.mjs` | real render |
| Source immutability, revisions, approvals | `test/integration.test.mjs`, `test/api.test.mjs` | — |
| Audio, rights, offline planner, routing, provider consent | `test/audio-ducking.test.mjs`, `test/assets.test.mjs`, `test/brain.test.mjs`, `test/router-money.test.mjs`, `test/render-consent.test.mjs` | real audio and providers |
| MCP, REST, CLI parity | `test/mcp.test.mjs`, `test/surfaces.test.mjs`, `test/parity.test.mjs` | real clients |

Checked after the gap round: every test file that imports anything changed since `6cbfcb8` (94 files, 441 pass, 0 fail, 0 skipped), typecheck, plugin package validation and package tests, on macOS. `test/creative.test.mjs` is left to CI. Nothing rendered; no FFmpeg, speech, model or provider run. CI passed on Windows, Ubuntu and macOS for `6cbfcb8`; it has not run on anything later.

## Unresolved external dependencies

| Dependency | Needed for |
| --- | --- |
| A full `ffmpeg`/`ffprobe` | LUTs, motion analysis, mix and stream checks at run time |
| Piper models, or an enabled expressive voice module or service | Narration beyond the bundled voice; Hindi and Gujarati |
| whisper.cpp, Montreal Forced Aligner | Transcription and aligned lip-sync |
| A paid or local model provider | Planner and frame review |
| ClamAV (optional), an identity provider | Upload scanning; remote MCP sign-in |
| Network installs | VA-001 remediation; package, container, Colab, Kaggle and Codespaces runs |
