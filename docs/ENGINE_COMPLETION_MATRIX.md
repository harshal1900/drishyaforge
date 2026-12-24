# Engine completion matrix

Updated 2026-12-24 (branch `engine-completion`, after the five final-completion workstreams, `534bb4c`). Each requirement is tracked five separate ways; none of them stands in for another:

| Column | Question | Values |
| --- | --- | --- |
| 1. Source | Is it written, reached by a real caller, and tested there (usually with stand-ins)? | implemented, partial, missing |
| 2. Dependencies | Are the tools, models and services it needs installed or configured, and was that checked? | stated per row |
| 3. Runtime acceptance | Has someone run it on real media or services and looked at the result? | **not started for every row** |
| 4. External providers | Does it need a service, server or product outside this computer's tools? | stated per row |
| 5. Remaining limitations | What is genuinely not done or not known | stated per row |

**Totals: 54 implemented in source, 1 partial, 0 missing, of 55.** Partial: headless setup/container/devcontainer (the image has not been built).

"Implemented" is not "complete": no media has been rendered, synthesised, mixed or sent to a provider. Acceptance will be run separately on cloud resources ([ACCEPTANCE.md](ACCEPTANCE.md)).

## Release readiness

Target: Sunday 2026-12-27. The source is written as tabled below; a release is not yet qualified.

**Blocks a release, or needs the owner's decision**

| Item | State |
| --- | --- |
| Runtime acceptance | Not started |
| VA-001 voice add-on | Audit clean and imports on macOS; synthesis output not verified, so the finding stays open |
| Package metadata | `package.json` is still `private` at version 0.1.0-alpha. Tarball and Git installs work; publication to the npm registry would be refused. Changing either is the owner's decision |
| Remotion licence | Not open source; larger organisations need a paid licence ([notices](../THIRD_PARTY_NOTICES.md)) |

**Qualifications to state with a release**

- Low findings of the final security review, not fixed: local-page capture sends a redirect to a private address before failing and does not restrict WebRTC; with `DRISHYAFORGE_CAPTURE=on` an agent can click through pages served on this computer; research discovery does not re-check `robots.txt` after a same-host redirect and keeps invisible characters in fetched text; a hosted PDF upload can start a renderer of up to 2 GB with no concurrency limit seen.
- A consuming project's `npm audit` reports moderate `semver` findings through Remotion's packages until it adds the documented override ([INTEGRATE.md](INTEGRATE.md)).
- Optional add-ons installed the old way, inside an installed package, are lost on upgrade; add-ons in `<workspace>/addons/` are kept ([INSTALL.md](INSTALL.md)).
- Hosted limits: a writer can overshoot its quota by what it writes within 250 ms; machines sharing a projects folder need synchronised clocks; what a removed machine or container left needs `df recover --elsewhere`; a provider call reserves room for the largest accepted answer, so it can be refused although the real file would fit; an asynchronous video that no longer fits stays pending and must be fetched after freeing room, within its two hours.
- Cost filtering affects embedders: for callers who are not cost administrators, custom response headers from extension routes are dropped, server-sent events, CSV, PDF and ZIP responses become 500, and `$`/USD amounts in filtered text are rewritten. Webhook answers are filtered for every caller in hosted mode.
- CLI `transcript` applies a transcript directly, while REST and MCP only propose it (owner decision whether to align them). The CLI records a `publish` approval that nothing uses.
- `test/storage.test.mjs` "processes importing at the same moment" failed once under load (100318 > 83686 bytes).
- Commercial use has conditions (Remotion's licence, share-alike and training-data terms): [licence inventory](LICENSE_INVENTORY.md).
- The original per-ID audit text is not available.

### Behaviour changes in the final-completion work

- Rig characters in scenes without mouth cues now move their mouths at render (`brief.narration.lipSync: false` turns it off).
- Unknown `audio.mix.processing` keys fail validation.
- A final render is refused when a script has no bundled or project font, or when requested sound clean-up needs a more capable FFmpeg than is available.
- The engine has new root dependencies (Noto Sans fonts, `fontkit`), so run `npm ci` after updating.

### Cannot be completed without outside verification or the owner

**Needs runtime verification on real tools, services or machines** (steps in [CLOUD_ACCEPTANCE.md](CLOUD_ACCEPTANCE.md))

1. Any render: layout, fonts and shaping, composition, rigs, grading, masks, exports, QA.
2. Any sound: synthesis (including VA-001), mix and processing, beat detection, pronunciation, lip-sync timing.
3. Subject detection accuracy on real pictures and footage.
4. whisper.cpp, Montreal Forced Aligner, word-safe cuts on real speech.
5. Full-FFmpeg stabilisation and LUTs on real footage; LibreOffice conversion; real browser capture.
6. Video generation with a real ComfyUI and model (needs a GPU), or a paid service.
7. Source search against real sources; model planner and frame review against a real model.
8. Container build, Codespace, Colab, Kaggle, the manual workflow; benchmarks; ClamAV and hosted sign-in with a real identity provider.
9. CI on the merged result (Windows, macOS, Ubuntu): not run on this work.
10. Plugin installs in real client products.

**Needs the owner's decision or action**

1. A default for `DRISHYAFORGE_CONTACT` (Wikimedia asks for a contact; none is sent unless set).
2. No Hindi Piper voice is cleared for commercial use: accept Kokoro/Parler for Hindi, or commission or license a voice.
3. `package.json` `private` and version; publishing to a registry.
4. Whether to offer the CC BY-SA 4.0 Gujarati voice, and the COCO/WIDER FACE/DUTS-trained detectors, for commercial work.
5. Remotion company or automation licence, if the use needs one.
6. Whether to ship the voice add-on (GPL components through `phonemizer`; VA-001 open).
7. Push, merge to the remote, release and deployment; accepting gated model terms (Indic Parler-TTS); any paid provider.

## Final development cycle requirements

| Requirement | 1. Source | 2. Dependencies | 3. Runtime acceptance | Evidence and what remains |
| --- | --- | --- | --- | --- |
| FFmpeg detection, with tests that catch wrong arguments | implemented | Bundled FFmpeg/ffprobe answer on macOS | not started | `scripts/doctor.mjs`; `test/ffmpeg-invocation.test.mjs` runs the real version and ability commands |
| Installed package renders, inspects layout, proposes mouth cues | implemented | npm registry; headless browser from `setup` | not started | `engine/ts.mjs`, `bin/`; `test/install-smoke.mjs` uses layout and compiles the compositions from a tarball. Nothing rendered from an installed copy |
| TTS dependency advisories | implemented (lockfile overrides) | Add-on installs and imports on macOS | not started | Synthesis unverified: [VA-001.md](VA-001.md) |
| Atomic storage quotas | implemented | none | not started | `engine/quota.mjs`; `test/storage.test.mjs`. Measured every 250 ms while writing |
| Recovery and cache cleanup after interrupted jobs | implemented | none | not started | `engine/recovery.mjs`, `engine/owner.mjs`; `df recover`; `test/storage.test.mjs`. Two-machine behaviour is simulated only |
| Authorised quarantine management | implemented | Release needs a malware scanner (ClamAV not installed) | not started | List, inspect, purge (CLI; REST, hosted only for a named quarantine administrator); release is the local owner's CLI after a fresh scan; no MCP tool |
| Caption timing for converted legacy episodes | implemented | none | not started | `engine/legacy.mjs`, `engine/timing.mjs`; `test/caption-phrases.test.mjs`. Not seen on rendered video |
| Provider costs visible to administrators only, on hosted interfaces | implemented | A real host application: none | not started | `api/guard-response.mjs`, `engine/costs.mjs`; `test/hosted-cost-surfaces.test.mjs` |
| Review and fix remaining source defects | done for what review found | none | not started | `test/defect-review.test.mjs`, `test/defect-review-providers.test.mjs`. Known limits are listed above; review cannot show there are no others |
| Documentation and release readiness | implemented | none | not applicable | README, this matrix, handoff, plugin documentation |
| Model-independent engineering and handoff instructions | implemented | none | not applicable | [ENGINEERING.md](ENGINEERING.md), `AGENTS.md`, `DEVELOPMENT_HANDOFF.md` |

## Requirements by section

Sections follow §3–§11 of the Final Development Master Prompt (54 rows implemented in source, 1 partial, 0 missing). The original per-ID audit text is not available, and the prompt states requirements per section, not per ID. So each section lists its IDs as **not individually mappable** and tracks them by the prompt's bullets. Unless marked as a retained regression item, a section's original audit status is red/orange (section-level only). **NOT RUN** marks what needs a real runtime, provider, browser or FFmpeg.

Short names: `E` = `engine/index.mjs` `createEngine`, reached by `engine/cli.mjs`, `mcp/tools.mjs` and the REST API (`api/api.mjs`, `api/editorial.mjs`); `render` = `engine/render/index.mjs` `render`, run by `engine/worker.mjs`.

## §3 Core, project, output, validation

IDs (not individually mappable): ENG-06, ENG-09, ENG-10, OUT-05, OUT-08, OUT-09, OUT-13.

| Requirement | 1. Source | 2. Dependencies | 3. Runtime acceptance | Source and entry point | Tests | 4. External providers | 5. Remaining limitations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| One core for legacy episodes and timeline; versioned migrations; edit/propose/apply/diff/restore | implemented | Setup installs them (headless browser, bundled FFmpeg); no render tried | not started | `engine/store.mjs` `openStore`; `engine/ops.mjs` `applyOps`, `diffDocuments`; `engine/contracts.mjs` `migrateDocument`; `engine/legacy.mjs`, `engine/legacy-layer.mjs`, `src/timeline/Legacy.tsx`, CLI `episode`; `test/legacy.test.mjs`; via `E` | `test/editing.test.mjs`, `test/integration.test.mjs` | none | Converted scenes are drawn by the legacy templates; captions use the legacy recorded phrases (a line without a take shares its time by length); lines without a take move mouths in a plain pattern; `scripts/video.mjs` stays a separate path on purpose and uses system fonts, not the bundled ones |
| Authored continuity bible, validated and linked to shots | implemented | Ready: npm packages only | not started | `engine/chapters.mjs` `chapterManifest` only lists what recurs; `engine/continuity.mjs` on CLI/REST/MCP, blocks finals; `test/continuity.test.mjs`; via `render` | `test/export-extras.test.mjs` | none | A bible check compares declarations (including outfits), not what the frames look like |
| Human approvals bound to revision, content and output settings; fail closed remotely; no self-approval | implemented | Ready: npm packages only | not started | `engine/store.mjs` `approve`; `engine/editorial-approval.mjs` `approveStoryboard`; `api/api.mjs` approvals route; `api/server.mjs` `configure`; bound per format to revision, hash, size and fps; storyboard approval required for finals; `test/render-approval.test.mjs`; via CLI `approve`, REST | `test/api.test.mjs`, `test/integration.test.mjs` | none | Approvals without an output binding fail closed. A change to sets, cast, camera or staging makes a storyboard approval stale and blocks finals. Local approval has no sign-in, so an agent with a shell could imitate it. The CLI records a `publish` approval that nothing reads |
| Custom dimensions reach segments, cache keys and manifest | implemented | Setup installs them (headless browser, bundled FFmpeg); no render tried | not started | `src/timeline/plan.ts` `sliceScene`; `engine/output.mjs` `canvasSize`, `outputSettings`; via `render` | `test/export-extras.test.mjs`, `test/render-cache.test.mjs` | none | Real frames at custom sizes NOT RUN |
| Content-aware reframing, safe areas, caption overlap, wrapping, Unicode and RTL fonts | implemented | Fonts for Latin, Devanagari, Gujarati, Arabic, Hebrew install with the engine; CJK fonts and the subject detector (ONNX Runtime Web and three models) are optional add-ons, not installed or checked here | not started | `src/timeline/layout.ts`, `src/timeline/boxes.ts`, `src/timeline/measure.ts`; `engine/subjects/`, `engine/fonts/`, `engine/compose.mjs`, `engine/layout-report.mjs`; via `subjects_detect`, `framing_propose` (`detect`), `compose_propose`, `layout_get` (CLI `subjects`, `frame`, `compose`, `layout`; REST), and `render` | `test/subjects.test.mjs`, `test/compose.test.mjs`, `test/fonts.test.mjs`, `test/layout-report.test.mjs`, `test/framing.test.mjs`, `test/media-layout.test.mjs`, `test/cjk-wrap.test.mjs` | none (models fetched once from their publishers) | Small detection models, decoded in tests from made-up tensors only: accuracy unknown, expect misses; no Thai, Tamil or other unbundled scripts (a final render is refused); widths outside a browser use Noto in place of system fonts; composing moves words, cards, diagrams and contained pictures, not characters or full-frame pictures; browser layout never seen; hosted and remote callers cannot run detection ([details](VISUAL_COMPOSITION.md)) |
| Post-render QA report bound to revision | implemented | Bundled ffprobe: starts on macOS; not used on media | not started | `engine/render/qa.mjs` `inspectRender`; CLI `qa`, REST `.../qa`, MCP `job_qa`; `test/job-qa.test.mjs`; via `render` writes `qa.json` | `test/render-qa.test.mjs` | none | Real ffprobe never run on a render |
| Export set: MP4, SRT/VTT, transcript, stems, posters, credits, chapters, manifest | implemented | Setup installs them (headless browser, bundled FFmpeg); no render tried | not started | `render`; `engine/render/chapter-marks.mjs` `chapterMarks`; via `E` `requestRender` | `test/render-jobs.test.mjs`, `test/export-extras.test.mjs` | none | No real encode |

## §4 Genre production and editing

IDs (not individually mappable): VID-01–VID-11, EDT-09, EDT-11, EDT-12, EDT-13, EDT-14, EDT-16, AI-09–AI-13.

| Requirement | 1. Source | 2. Dependencies | 3. Runtime acceptance | Source and entry point | Tests | 4. External providers | 5. Remaining limitations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Editable genre templates with overrides and custom registration | implemented | Ready: npm packages only | not started | `engine/templates/index.mjs` `buildFromTemplate`, `listTemplates`; `engine/templates/registry.mjs` `checkTemplate`; via `template_propose`, CLI `template` | `test/templates.test.mjs`, `test/creative.test.mjs` | none | Look unreviewed |
| Brief and storyboard with shots and cues, review and targeted revision | implemented | Offline rules need none; a model is optional, not configured | not started | `engine/editorial-storyboard.mjs` `planStoryboard`, `cueList`; `engine/editorial-revision.mjs` `proposeRevision`; `engine/ops.mjs` `setStoryboard`; via `E` | `test/editorial-storyboard.test.mjs`, `test/editorial-revision.test.mjs` | model provider (optional) | Live model NOT RUN |
| Technical tutorials from real captures; presentation/PDF intake | implemented | PDF add-on (or your `pdftoppm`), your LibreOffice for `.ppt`/`.odp`/`.key`, capture add-on with Chromium: none installed or checked here | not started | `engine/capture-run.mjs`, `capture/capture.mjs`; `engine/intake-capture.mjs`, `engine/intake-slides.mjs`, `engine/media/slide-pages.mjs`, `engine/media/office.mjs`, `engine/media/pdf-worker.mjs`; via `captureRun`, `slidePages`, `slides_propose` (CLI, REST, MCP `capture_run` behind the person's switch) | `test/capture-run.test.mjs`, `test/presentation-formats.test.mjs`, `test/slide-pages.test.mjs`, `test/intake.test.mjs`; CI step for the real PDF add-on (not yet run) | none | No real browser capture or LibreOffice conversion; capture does only wait, click, shot, mark and pause (no typing or sign-in); LibreOffice substitutes fonts, drops animation and has partial Keynote support; scanned or encrypted PDFs are not read ([details](MEDIA_INTAKE.md)) |
| Existing footage: word-safe cuts, source-to-edited time map, split/trim with speech | implemented | Word timings supplied, or your whisper.cpp with a model from `df whisperModel`: neither installed or checked here | not started | `engine/audio/cuts.mjs`, `engine/audio/recognisers.mjs`, `engine/audio/whisper-models.mjs`, `engine/timing.mjs`, `engine/narration-edit.mjs`; via `whisperModel`, `transcribeLocal`, `cuts_propose`, `timemap_get` | `test/transcript-cuts.test.mjs`, `test/editing.test.mjs`, `test/narration-edit.test.mjs`, `test/narration-recorded.test.mjs` | none | Recordings without measured word timings are not divided; small models err, more outside English; built-in filler words are English only; whisper.cpp and cut audio never run on media; CLI `transcript` applies directly while REST and MCP propose |
| Smooth time remap with pitch strategy | implemented | Bundled FFmpeg (atempo); not used on media | not started | `engine/ops.mjs` `speedRamp`; continuous `layer.ramp`; `test/speed-ramp.test.mjs`; via `edit_apply` | `test/editing.test.mjs` | none | Sound is atempo pieces with pitch kept; ramped clips refuse `cutSourceRanges`; FFmpeg NOT RUN |
| Masks, blend, adjustable grading, stabilisation | implemented | Stabilisation, LUTs and motion analysis need your full FFmpeg (libvidstab, lut3d): not installed here; the bundled build lacks those filters | not started | `engine/media/derive.mjs`, `engine/media/vidstab.mjs`, `engine/media/lut.mjs`, `engine/media/system-ffmpeg.mjs`; `src/timeline/Layers.tsx`; via `derive` (`stabilize`, `lut`), `framing_propose` (`analyse`), `render` | `test/stabilise.test.mjs`, `test/ffmpeg-capabilities.test.mjs`, `test/layer-effects.test.mjs`, `test/timelineEditing.test.mjs`; CI runs the real command lines on Ubuntu (not yet run) | none | Rotation and translation are corrected by the derived copy (`derive stabilize`); the editable per-frame shifts of `framing_propose` `analyse` are translation only; derived copies are 8-bit H.264; HDR and log footage are not converted before a LUT; the picture was never seen |
| Regression: trim, reorder, freeze, split, crop, rotate, zoom, crossfades, PIP, kinetic type | implemented | Setup installs them (headless browser, bundled FFmpeg); no render tried | not started | `engine/ops.mjs` `applyOps`; `src/timeline/Timeline.tsx`; via `E` | `test/timelineEditing.test.mjs`, `test/timeline.test.mjs` | none | Picture NOT RUN |
| Intelligent B-roll without silent placeholders | implemented | Ready: npm packages only | not started | `engine/editorial-broll.mjs` `planBroll`; via `broll_plan` | `test/editorial-research.test.mjs` | none | Held material only |
| Product/food marketing and variants | implemented | A video server (your ComfyUI with a model) or a paid service: none configured | not started | `engine/motion-plan.mjs`, `engine/providers/comfyui.mjs`, `engine/providers/generators.mjs`, `engine/editorial-variants.mjs`, `config/comfyui/`; via `motion_propose`, `variant_propose`, `generate_start` (CLI `motion`, `generate`; REST) | `test/video-generation.test.mjs` (fake server), `test/templates.test.mjs`, `test/editorial-review.test.mjs` | **required** for any generated motion: self-hosted ComfyUI with model weights (recommended: Wan 2.2 TI2V-5B), or OpenRouter (paid) | No video has been generated; the preset workflows were written from the official template and never run; one clip per request; ComfyUI has no sign-in (keep it on loopback); without a provider a final render refuses the unfulfilled request ([details](VIDEO_GENERATION.md)) |
| AI planner over validated operations; routing, budgets, consent | implemented | Offline rules ready; model providers not configured | not started | `engine/brain/index.mjs` `planRequest`; `engine/brain/router.mjs` `createRouter`; spending caps in `engine/providers/budget.mjs`; via `plan_request`, CLI `plan` | `test/brain.test.mjs`, `test/router.test.mjs`, `test/router-money.test.mjs`, `test/provider-budget.test.mjs` | model provider (optional; offline rules work without) | Real models NOT RUN |
| Source research with claim/evidence mapping | implemented | Network access and your consent; not tried | not started | `engine/editorial-research.mjs` `checkResearch`; `engine/research/discovery.mjs`; via `research_discover` (CLI `discover`, REST), `research_check` | `test/editorial-research.test.mjs`, `test/research-discovery.test.mjs` | Wikipedia, Wikidata, optionally your SearXNG; no paid search | Search returns word matches as candidates, never verification: a person picks the quotes; paraphrases and translations are missed; sites may copy each other; no source was ever contacted; not offered to remote or hosted callers ([details](RESEARCH_DISCOVERY.md)) |
| Visual-frame analysis and post-render review loop | implemented | A vision model: not configured | not started | `engine/editorial-review.mjs` `reviewRender`, `analyseFootage`, `ffmpegSampler`, `modelAnalyser`; CLI `--analyse`, REST, MCP with consent, price and budget checks; via `footage_review`, `footage_analyse` | `test/editorial-review.test.mjs`, `test/provider-budget.test.mjs` | vision model (optional) | No real model, FFmpeg or render run; model, daily, project and token caps applied; hosted and remote callers refused |

## §5 Characters and animation

IDs (not individually mappable): ANI-01–ANI-15, ANI-17, ANI-18. ANI-16 is a retained regression item whose per-ID text is also unavailable.

| Requirement | 1. Source | 2. Dependencies | 3. Runtime acceptance | Source and entry point | Tests | 4. External providers | 5. Remaining limitations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Arbitrary cast; unknown actors fail | implemented | Ready: npm packages only | not started | `engine/rig.mjs` `resolveActor`, `castProblems`; `engine/ops.mjs` `setCast`; via `engine/schema.mjs` `validateDocument` | `test/rig.test.mjs`, `test/second-draft.test.mjs` | none | `pip`/`moss` remain the legacy default without a cast |
| 2D rig renderer, open data-only format, safe import | implemented | Setup installs them (headless browser, bundled FFmpeg); no render tried | not started | `engine/rig.mjs` `validateRig`; `engine/rig-import.mjs` `importRig`; `engine/rig-pose.mjs` `solvePose`; `src/characters/Rig.tsx`, `src/characters/Actor.tsx`; via `rig_propose`, `render` | `test/rig.test.mjs`, `test/rig-pose.test.mjs` | none | Picture NOT RUN |
| Actor movement, gestures, idle/blink, anchors, props | implemented | Setup installs them (headless browser, bundled FFmpeg); no render tried | not started | `engine/rig-pose.mjs` `actorState`, `propState`, `blinkAt`; `engine/rig.mjs` `ACTION_TYPES`; via `render` | `test/rig-actions.test.mjs` | none | 2D only; motion quality never seen |
| Speaker separate from narrator; speech-driven mouth cues | implemented | Better timing needs the timestamped Kokoro model, Montreal Forced Aligner or whisper.cpp: none installed. Without them, timing is estimated from loudness | not started | `engine/render/lip-sync.mjs`, `engine/audio/speech-align.mjs`, `engine/audio/visemes.mjs`, `engine/rig-mouth.mjs`; via `render`, `mouth_cues_propose` | `test/speech-align.test.mjs`, `test/rig-mouth.test.mjs` | none (all local tools) | Spelling-based mouth shapes: Hindi and Gujarati read letter by letter, Latin spelling is a rough guess, other scripts only open and close; marked approximate unless from phone times; built-in figures (pip, moss) only open and shut; never seen or heard |
| Sets, layers, lights, virtual camera, continuity, no placeholder in final | implemented | Setup installs them (headless browser, bundled FFmpeg); no render tried | not started | `engine/rig-stage.mjs`, `engine/rig-pose.mjs`, `engine/rig.mjs` (outfits), `engine/ops.mjs` `setSets`, `setWardrobe`; via `src/timeline/Timeline.tsx` | `test/rig-stage.test.mjs`, `test/rig-actions.test.mjs`, `test/wardrobe.test.mjs` | none | A scene can change outfits that the rig defines; an outfit redraws parts, it does not add new garments to a rig that lacks them; parallax and compositing never seen |
| Generic tests for "The Second Draft of Morning" | implemented | Voice add-on (VA-001 gate) or own recordings | not started | `test/second-draft.test.mjs` (spec, no story-specific code) | `test/second-draft.test.mjs` | none | Acceptance render NOT RUN |

## §6 Speech and sound

IDs (not individually mappable): AUD-03–AUD-07, AUD-09, AUD-10, AUD-13, AUD-17–AUD-20.

| Requirement | 1. Source | 2. Dependencies | 3. Runtime acceptance | Source and entry point | Tests | 4. External providers | 5. Remaining limitations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Voice capability negotiation; an expressive local/free adapter | implemented | Kokoro add-on, eSpeak NG, Piper with a voice pack, or Indic Parler-TTS: none configured or run | not started | `engine/providers/voice.mjs`, `engine/providers/speak.mjs`, `engine/providers/piper.mjs`, `engine/providers/parler.mjs`, `tts/indic_parler.py`, `engine/audio/voice-packs.mjs`; via `voice_plan` (CLI `voices`, REST), `render` | `test/voice-plan.test.mjs`, `test/voice-packs.test.mjs`, `test/voice-negotiation.test.mjs`, `test/audio-voice-chain.test.mjs` | optional paid services (OpenAI-compatible speech, ElevenLabs) | Parler emotions are untested by its publisher for Hindi, Gujarati and English; it is about 3.8 GB and slow without a GPU; nothing synthesised ([details](VOICE.md)) |
| Multilingual voice and captions without silent English fallback | implemented | Hindi: eSpeak NG with the local voice, or Parler. Gujarati: Piper pack or Parler. None installed | not started | `engine/audio/language.mjs`, `engine/audio/espeak.mjs`, `engine/audio/kokoro-speak.mjs`; via `voice_plan`, `render` | `test/narration-language.test.mjs`, `test/kokoro-languages.test.mjs`, `test/voice-plan.test.mjs` | none required | No Hindi Piper voice is cleared for commercial use; the local voice's Hindi voices are graded C by their publisher; the Gujarati Piper voice is CC BY-SA 4.0; pronunciation never heard |
| Local transcription and forced alignment; supplied timings | implemented | whisper.cpp and MFA: not installed | not started | `engine/audio/recognisers.mjs`, `engine/audio/whisper-models.mjs`, `engine/audio/word-timings.mjs`, `engine/audio/analyse.mjs`; via `line_align`, `transcribe_local`, CLI `alignLocal`, `whisperModel`, `beats_detect` | `test/speech-local.test.mjs`, `test/word-timings.test.mjs` | none | Whisper and aligner output parsing is tested on samples only; refused on hosted REST and remote MCP |
| Per-line takes by content hash | implemented | Ready: npm packages only | not started | `engine/render/line-cache.mjs` `openLineCache`; `engine/providers/speak.mjs`; via `addNarration` | `test/line-cache.test.mjs` | none | — |
| No narration overrun; no silent truncation | implemented | Needs a voice or recordings; none made | not started | `engine/narration-layout.mjs` `layoutNarration`; via `render` | `test/narration-layout.test.mjs` | none | Measured with real audio NOT RUN |
| Separate tracks, ducking, fades, stems, processing | implemented | Bundled FFmpeg; no mix run. Noise/EQ filters need a full FFmpeg (not installed) | not started | `engine/audio/plan.mjs`, `engine/audio/ffmpeg-mix.mjs`, `engine/audio/filters.mjs` (with low-pass, gate, de-esser, limiter), `engine/audio/mix-tool.mjs`; via `render` | `test/ffmpeg-mix.test.mjs`, `test/audio-ducking.test.mjs`, `test/audio-processing.test.mjs`, `test/render-final.test.mjs` | none | Unknown processing steps are refused, and a final render is refused when the clean-up asked for needs a fuller FFmpeg; nothing mixed or heard |
| Beat detection, markers, beat-synced proposals | implemented | Bundled FFmpeg; not used on media | not started | `engine/audio/beats.mjs` `detectBeats`; `engine/audio/beat-edit.mjs` `proposeBeatEdits`, `cueMusic`; `setBeats` and beat tools on all surfaces; via `beats_detect`, CLI `beats`, `beatEdits` | `test/speech-local.test.mjs`, `test/beat-edit.test.mjs` | none | Detection on real audio NOT RUN |
| One shared render-time mixer, including legacy rules | implemented | Bundled FFmpeg; no mix run | not started | `engine/audio/ffmpeg-mix.mjs` `ffmpegMixArgs` for `planMix` and `engine/audio/soundtrack-plan.mjs` `planSoundtrack`; `engine/audio/ffmpeg-command.mjs` `runMix`; via `render`, `npm run video` (`scripts/soundtrack.mjs`), `scripts/chunks.mjs` | `test/audio-unified.test.mjs`, `test/ffmpeg-mix.test.mjs`, `test/audio-ducking.test.mjs` | none | Verified at plan and argument level only; FFmpeg NOT RUN, nothing listened to |

## §7 Assets and rights

IDs (not individually mappable): AST-05–AST-09, AST-11, AST-14, AST-18.

| Requirement | 1. Source | 2. Dependencies | 3. Runtime acceptance | Source and entry point | Tests | 4. External providers | 5. Remaining limitations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Openverse, Pexels, Pixabay, Wikimedia, Freesound discovery and import | implemented | Services not contacted; Pexels, Pixabay and Freesound need keys (none set) | not started | `engine/providers/stock.mjs` `wikimedia`, `freesound`; `engine/providers/index.mjs` `createMediaService`; via `media_search`, `media_add` | `test/stock-open.test.mjs`, `test/media-providers.test.mjs` | the five services; Pexels, Pixabay and Freesound need your keys | Real APIs NOT RUN; keys conditional |
| Rights-aware music path; no scraping; cleared import | implemented | Ready: npm packages only | not started | `engine/assets/sound.mjs` `findSound`, `clearedImport`; via `sound_find`, CLI `clearedImport` | `test/asset-sound-data.test.mjs` | none | No SoundCloud adapter (cleared import is the fallback) |
| Safe import of media, fonts, SVG, atlases | implemented | Bundled ffprobe; no real files decoded | not started | `engine/assets/svg.mjs` `sanitizeSvg`; `engine/media/probe.mjs` `sniff`; `engine/assets/net.mjs` `safeFetch`; `engine/assets/data.mjs` `checkFont`, `checkAtlas`; font and atlas checks at import; `test/asset-import.test.mjs`; via `E` `importAsset` | `test/svg-import.test.mjs`, `test/upload-scan.test.mjs` | none | Real decoding NOT RUN |
| Persistent catalogue: populate, dedupe, search, expiry, deletion | implemented | Ready: npm packages only | not started | `engine/assets/catalog.mjs` `openCatalog`; `engine/assets/discovery.mjs` `planAssets`; imports fill it; `test/asset-catalog.test.mjs`; via `assets_plan`, CLI `catalog` | `test/catalog-tags.test.mjs`, `test/asset-discovery.test.mjs` | none | No shared catalogue for tenants; derived assets are not catalogued. Declaring the same bytes again only tightens rights |
| Licence gates and provenance on final deliverables; credits and obligations | implemented | Ready: npm packages only | not started | `engine/assets/gate.mjs` `assertDeliverable`, `deliverableReport`, `obligationsText`; `engine/assets/rights.mjs` `normalizeRights`; rig and voice rights, person-only consent, `rights-report.json`; `test/asset-rights-report.test.mjs`; via `render` (final), `deliverable_report` | `test/asset-gate.test.mjs`, `test/assets.test.mjs` | none | A declaration, not proof; cloned voices are declared, not detected |

## §8 Performance

IDs (not individually mappable): PERF-06–PERF-09, PERF-11–PERF-14. Retained regression items: PERF-01–05, 10.

| Requirement | 1. Source | 2. Dependencies | 3. Runtime acceptance | Source and entry point | Tests | 4. External providers | 5. Remaining limitations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Persisted bundle; lazy browser; cached requests start none | implemented | Compositions compile from a packed install (macOS; CI repeats it); browser not exercised | not started | `engine/render/bundle.mjs` `prepareBundle`, `bundleKey`; `render` `draw`; via `engine/render/heavy.mjs` `createRenderer` | `test/render-cache.test.mjs` | none | Real bundling NOT RUN |
| Per-scene dependency keys, locks, atomic writes, recovery | implemented | Ready: npm packages only | not started | `engine/render/cache.mjs` `segmentKey`, `pin`; `engine/render/lock.mjs` `acquire`; `engine/jobs.mjs` `updateJob`; via `render`, `engine/worker.mjs` | `test/render-cache.test.mjs`, `test/render-jobs.test.mjs` | none | — |
| Resource-bounded concurrency, cancellation, resume, cache quota | implemented | Ready: npm packages only; container memory limits are read, never tried under a real limit | not started | `engine/render/resources.mjs` `defaultConcurrency`; `engine/jobs.mjs` `resumeJob`; `engine/render/cache.mjs` `pruneCache`; `engine/limits.mjs`, retries use `resumeJob`; `test/limits.test.mjs`, `test/render-resume.test.mjs`; via `job_retry` | `test/render-jobs.test.mjs`, `test/storage.test.mjs` | none | Quotas are reservations (`engine/quota.mjs`); a writer is measured every 250 ms, so it can pass its limit by what it writes in that time (see the final-cycle table) |
| Stream-copy join with compatibility check and re-encode fallback | implemented | Bundled FFmpeg/ffprobe: start on macOS; no join run | not started | `render` concat join; ffprobe check and re-encode fallback; `test/render-streams.test.mjs`; via `render` | `test/timeline.test.mjs` | none | FFmpeg/ffprobe NOT RUN |
| Stage metrics and benchmarks for 1/3/5/15 minutes | implemented | Real renders needed; none run | not started | `engine/render/resources.mjs`, `scripts/bench/timeline-bench.mjs`; via `manifest.json`, `npm run bench` (`-- --run`, `compare`) | `test/bench.test.mjs` (fake renderer), `test/render-metrics.test.mjs`, `test/process-tree.test.mjs` | none | No benchmark has been run; sampled figures are lower bounds; the Windows and Linux samplers are tested on fixtures only |

## §9 Plugins and interoperability

IDs (not individually mappable): INT-11–INT-16. Retained: CLI, API, MCP, AGENTS.md, SKILL.md.

| Requirement | 1. Source | 2. Dependencies | 3. Runtime acceptance | Source and entry point | Tests | 4. External providers | 5. Remaining limitations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Core package: exports, bin, safe pack, allowlist | implemented | npm registry; consumer override for `semver` ([INTEGRATE.md](INTEGRATE.md)) | not started | `package.json` `exports`, `bin/`, `api/client.mjs`, `engine/addons.mjs`, `scripts/addon.mjs` | `test/package.test.mjs`, `test/install-smoke.mjs`, `test/installed-imports.test.mjs`, `test/client.test.mjs`, `test/addons.test.mjs`, `test/lockfiles.test.mjs` | npm registry | `package.json` is `private` at 0.1.0-alpha: tarball and Git installs work, registry publication is refused. Nothing has been rendered from an installed copy. Add-ons in the workspace survive an upgrade; old in-package installs do not |
| Claude, ChatGPT/Codex, Gemini and generic packages | implemented | The clients themselves: not tried | not started | `integrations/tooling/package-plugins.mjs`, `integrations/tooling/validate-packages.mjs`; `integrations/plugins/`; `.claude-plugin/marketplace.json`; via packaging scripts, CI | `integrations/tooling/test-packages.test.mjs` | the client products | Client installs NOT RUN; directory listing conditional |
| Authenticated remote MCP over Streamable HTTP with tenant isolation | implemented | An identity provider and hosting: none | not started | `mcp/http.mjs` `createMcpHttpServer`, `configureHttp`; `mcp/auth.mjs` `createVerifier`; `mcp/remote-tools.mjs` `remoteTools`; `mcp/serve-http.mjs` `createHttpApp`; via `npm run mcp:http` | `test/mcp-http.test.mjs`, `test/signed-links.test.mjs` | **required**: an identity provider and hosting | Real identity provider and client NOT RUN; no per-tenant provider billing |
| One capability registry across interfaces | implemented | Ready: npm packages only | not started | `api/parity.mjs` `CAPABILITIES` | `test/parity.test.mjs` | none | Remaining omissions are deliberate and each has its reason in the registry (person-only acts, local files) |
| Skill names every operation | implemented | Ready: npm packages only | not started | `skills/drishyaforge/SKILL.md`, `skills/drishyaforge/references/data-contract.md` | `test/integration.test.mjs` | none | — |

## §10 Cloud acceptance

IDs (not individually mappable): CLD-02–CLD-10.

| Requirement | 1. Source | 2. Dependencies | 3. Runtime acceptance | Source and entry point | Tests | 4. External providers | 5. Remaining limitations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Headless setup, doctor, container, devcontainer | partial | Docker and a Codespace: never built here | not started | `integrations/cloud/scripts/df-cloud-setup.sh`, `integrations/cloud/scripts/df-cloud-doctor.sh`, `integrations/cloud/Dockerfile`, `.devcontainer/devcontainer.json`; `test/cloud.test.mjs`; via manual | `test/cloud.test.mjs` (reads the files); a CI `container` job builds the image and runs the doctor in it, not yet run | Docker or GitHub Codespaces | **Partial:** no test has built the image or opened the devcontainer, so the files may not work as written; it flips to implemented when the CI container job passes (Codespaces still needs a person). Debian packages are not pinned |
| Manual workflow with chosen scenario and format; cheap CI only on push | implemented | GitHub Actions; acceptance workflow never dispatched | not started | `.github/workflows/ci.yml`; `.github/workflows/acceptance.yml` (manual, media off by default); via `ci.yml` dispatch | `test/cloud.test.mjs` (triggers, inputs, gating, read from the file) | GitHub Actions | Never dispatched |
| Colab and Kaggle notebooks; generic cloud agent workflow | implemented | Those services: not tried | not started | `integrations/cloud/colab/drishyaforge_acceptance.ipynb`, `integrations/cloud/kaggle/drishyaforge_acceptance.ipynb`; `docs/CLOUD_ACCEPTANCE.md`; `test/cloud.test.mjs`; via user-run cells | `integrations/cloud/scripts/run-notebook.py` executes every cell with rendering switched off (macOS, 2026-12-24; CI `notebooks` job); `test/cloud.test.mjs`, `test/docs.test.mjs` | Google Colab, Kaggle | Run here outside Colab and Kaggle with their helpers stubbed. Those services, the renderer install and the render cells have not been run |

## §11 Safety and docs

IDs (not individually mappable): SEC-06, SEC-07, SEC-10–SEC-12.

| Requirement | 1. Source | 2. Dependencies | 3. Runtime acceptance | Source and entry point | Tests | 4. External providers | 5. Remaining limitations |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Pluggable scanning, fail closed, signatures, safe decode | implemented | ClamAV: not installed (optional) | not started | `engine/assets/screen.mjs`, `engine/store.mjs` `importAsset`, `scripts/lib/hosted.mjs` (`doctor --hosted`) | `test/screening.test.mjs`, `test/upload-scan.test.mjs`, `test/hosted-doctor.test.mjs` | your ClamAV (optional locally, needed to serve others) | ClamAV never run; `doctor --hosted` passing is not a security review ([details](HOSTED_READINESS.md)) |
| VA-001 TTS dependency advisories | implemented (overrides); gate open | Patched versions install and import on macOS; audit clean 2026-12-24 | not started | `tts/package.json` overrides; `docs/VA-001.md`; `test/lockfiles.test.mjs`; via `npm ci --prefix tts` | `test/lockfiles.test.mjs`; CI install-and-import step | npm registry | Synthesis output with `sharp` 0.35.6 and `tar` 8.1.12 is unverified, so the release gate stays open ([VA-001](VA-001.md)) |
| Setup and doctor with feature flags and readiness | implemented | Doctor run on macOS; full setup not run from a clean machine | not started | `scripts/setup.mjs`, `scripts/doctor.mjs`; `test/readiness.test.mjs`; via `npm run setup`, `npm run doctor` | `test/readiness.test.mjs`, `test/ffmpeg-invocation.test.mjs`, `test/addons.test.mjs`, `test/hosted-doctor.test.mjs` | none | The bundled FFmpeg is now found: a test runs the real doctor, FFmpeg and ffprobe version commands. No media processed |
| Truthful docs, licences, acceptance plan, showcase copy | implemented | Ready: npm packages only | not started | `docs/`, `THIRD_PARTY_NOTICES.md`, [LICENSE_INVENTORY.md](LICENSE_INVENTORY.md), `CHANGELOG.md` | `test/docs.test.mjs` | none | Review by the owner |

## Retained green capabilities: regression evidence

| Capability | Tests | Run NOT RUN |
| --- | --- | --- |
| Formats, cache, resume, exports, jobs | `test/render-cache.test.mjs`, `test/render-jobs.test.mjs`, `test/export-extras.test.mjs` | real render |
| Source immutability, revisions, approvals | `test/integration.test.mjs`, `test/api.test.mjs` | — |
| Audio, rights, offline planner, routing, provider consent | `test/audio-ducking.test.mjs`, `test/assets.test.mjs`, `test/brain.test.mjs`, `test/router-money.test.mjs`, `test/render-consent.test.mjs` | real audio and providers |
| MCP, REST, CLI parity | `test/mcp.test.mjs`, `test/surfaces.test.mjs`, `test/parity.test.mjs` | real clients |

The last CI run, 51613481568 on `a24e596` (2026-12-24, before the final-completion work), passed on Ubuntu, macOS, Windows and Node 22.18: typecheck, the whole test suite, the install smoke test, plugin package validation and the voice add-on install and import. Nothing rendered; no media FFmpeg, speech, model or provider run.

## Unresolved external dependencies

| Dependency | Needed for |
| --- | --- |
| A full `ffmpeg`/`ffprobe` with libvidstab | LUTs, stabilisation, motion analysis, some sound clean-up |
| eSpeak NG, Piper with a pack, Indic Parler-TTS, or a voice service | Hindi, Gujarati and expressive narration |
| whisper.cpp, Montreal Forced Aligner | Transcription and better lip-sync timing |
| ComfyUI with a video model, or a paid video service | Generated motion |
| A paid or local model provider | Planner and frame review |
| Add-ons: subject detection, CJK fonts, PDF, capture, MCP, voice; your LibreOffice | The features they name |
| ClamAV, an identity provider | Serving other people |
| Docker, Codespaces, Colab, Kaggle | The cloud environments |
