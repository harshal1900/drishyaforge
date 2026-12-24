# Requirements check (2026-12-24)

The development requirements for the open engine, first checked at `3c3c314`; rows known to have changed since were corrected on 2026-12-24. Rows were updated again after the final-completion work. This is a summary; [ENGINE_COMPLETION_MATRIX.md](ENGINE_COMPLETION_MATRIX.md) is newer and wins where they differ. Requirements for applications built on the engine are tracked with those applications.

**Status:** Implemented (code is there and connected), Partial (some of it), Not implemented, Blocked (needs something only a person can provide).
**Checked by:** *mock* = a unit test with fakes; *static* = read, type check or syntax check only; *not run* = nothing executed. Nothing has been rendered, synthesised, sent to a provider or opened in a browser, so no row means "works for real".

## Engine and editing

| Requirement | Status | Checked | Notes |
| --- | --- | --- | --- |
| One versioned project, revisions, restore, hash-bound approvals | Implemented | mock | |
| Render jobs: queue, cancel, retry, progress | Implemented | mock | With a fake renderer |
| CLI and programmatic API | Implemented | mock, static | CLI commands mostly static |
| Import with checks, originals never changed | Implemented | mock, static | Real probing not run |
| Trim, split, reorder, jump cuts, crop, zoom, speed, freeze, picture-in-picture | Implemented | mock | `speedRamp` is a continuous ramp, one clip without narration; its sound is tempo pieces with pitch kept (not heard on real media) |
| Transitions, including crossfade | Implemented | mock | Never watched |
| Position, scale, rotation, type and caption styles, resolution and frame rate | Implemented | mock | |
| Waveforms and layer boxes for editors | Implemented | mock | |
| Four frame shapes, responsive layout, safe areas | Implemented | mock | A format can have its own size, short side 720 to 1080 (`setExport` `sizes`). Text fitting is estimated; custom sizes never seen |
| Genre templates, product ad and cinematic commercial | Implemented | mock | Templates produce operations; look unreviewed |
| Kinetic text, callouts, diagrams, parallax, data-only character rigs, sets and virtual camera | Implemented | mock | Picture never rendered. No tracking, rotoscoping or 3D. Generated footage only through a video provider you set up |
| MP4 export, poster, SRT, VTT, transcript, credits, manifest | Implemented | mock | Stems per kind of sound (`setExport` `stems`), before loudness correction |
| Per-scene cache, shared bundle, resume, pruning, cache quota | Implemented | mock | 1, 5 and 15 minute timings unmeasured |
| Chapter manifest and continuity bible | Implemented | mock | An authored bible is validated and blocks finals; a scene can change a rig's outfit |
| Proxy and normalised working media | Implemented | mock | `deriveAsset` and REST `derive`; FFmpeg never run |

## Speech and sound

| Requirement | Status | Checked | Notes |
| --- | --- | --- | --- |
| Narration with the local voice, per-line voice, speed and delivery; optional Piper voices by language | Implemented | mock, static | Deliveries a voice cannot perform are reported. Never synthesised |
| Expressive narration through outside services, with fallback | Implemented | mock | Request shapes read from documentation, never sent |
| Transcript import and correction, cut proposals | Implemented | mock | |
| Speech recognition | Implemented | mock | An OpenAI-compatible service or local server (consent, price, credit hook), or your own whisper.cpp; neither has been called. The hosted default model `whisper-1` is listed as ending 2027-02-26 |
| Forced alignment of a known script | Implemented | mock | Your own Montreal Forced Aligner, or supplied word timings; the aligner has not been run |
| Tracks, gain, fades, mute, ducking, loudness target | Implemented | mock, static | `addTrack`, `updateTrack`, `removeTrack`; FFmpeg mix for every render; beat detection connected. Never listened to |
| Noise reduction, EQ, compression | Implemented | mock | Noise reduction and EQ are wired (`derive` `cleanup`) but need your own FFmpeg (`deps.ffmpeg`, `deps.filters`); compressor, low-pass, gate, de-esser and limiter steps exist too; all need a full FFmpeg for some filters |

| Voices for Hindi and Gujarati, speech-timed lip-sync | Implemented | mock | eSpeak NG, Piper or Indic Parler-TTS you install; [VOICE.md](VOICE.md) |

## Intake, composition and generation

| Requirement | Status | Checked | Notes |
| --- | --- | --- | --- |
| Local subject detection, bundled script fonts, per-shape composition, layout checks | Implemented | mock | [VISUAL_COMPOSITION.md](VISUAL_COMPOSITION.md) |
| PDF pages, presentations, page capture, local transcription, stabilisation, LUTs | Implemented | mock | [MEDIA_INTAKE.md](MEDIA_INTAKE.md) |
| Generated motion through a video provider; source search | Implemented | mock | [VIDEO_GENERATION.md](VIDEO_GENERATION.md), [RESEARCH_DISCOVERY.md](RESEARCH_DISCOVERY.md) |
| Container, devcontainer, Colab and Kaggle notebooks | Source complete | static, CI | The container image builds and notebook cells run with rendering off in CI; Codespaces, Colab and Kaggle not tried |

## Assets, providers and the planner

| Requirement | Status | Checked | Notes |
| --- | --- | --- | --- |
| Rights record on every asset, attribution, commercial and no-derivative checks | Implemented | mock | A declaration, not proof |
| Correcting a rights record | Implemented | mock | Person only, through the API; no operation or MCP tool |
| Stock search and import (Openverse, Wikimedia Commons, Freesound, Pexels, Pixabay) | Implemented | mock | Never called; some need a key. Thumbnails are fetched by the server |
| Voice, music, sound effect, picture and video adapters with consent, price and limits | Implemented | mock | Never called |
| Spending bounded across retries, polling and failures; optional billing hook | Implemented | mock | Kept per record folder (one per customer when hosted) and per `total`, `month` or `day` |
| Planner: offline rules, editor context, OpenRouter and direct or local models, budgets, escalation | Implemented | mock | No model has been called |

## Interfaces, safety and delivery

| Requirement | Status | Checked | Notes |
| --- | --- | --- | --- |
| REST API with CSRF, host and body limits; hosted mode fails closed | Implemented | mock | No security audit |
| MCP server (stdio and authenticated HTTP), AGENTS.md, quick start | Implemented | mock, static | No real client has connected |
| Portable skill | Implemented | mock | `test/integration.test.mjs` checks that it names every client operation |
| Upload checks: extension, declared type, signature | Implemented | mock | |
| Atomic storage quotas, recovery of killed jobs, quarantine management | Implemented | mock | Unit tests pass in CI on three systems |
| Installable package (tarball, Git URL) | Implemented | install test | Compositions compile; nothing rendered from an installed copy |
| Provider costs for administrators only on hosted surfaces | Implemented | mock | No real host application |
| Malware and moderation scanning | Partial | mock | A fail-closed hook; no scanner ships |
| Mock publishing with approval safeguards | Implemented | static | Tests exist, not run in this pass |
| Browser studio | Outside this repository | | Built on the REST API |
| One-command setup and doctor | Implemented | mock | Flags and report tested with stand-ins; setup itself not run |
| Licence inventory and notices | Implemented | static | [LICENSE_INVENTORY](LICENSE_INVENTORY.md), [THIRD_PARTY_NOTICES](../THIRD_PARTY_NOTICES.md) |
| Official Remotion agent plugin | Implemented | static | Installed on the development machine as `remotion@remotion` 4.0.560 (the engine pins 4.0.550); not vendored or declared here |
| VA-001 voice add-on advisories | Partial | install and import | Synthesis unverified: [VA-001.md](VA-001.md) |
| Cross-agent consistency run | Not implemented | not run | Needs separate real sessions |
| Acceptance: tests, renders, listening, creative review | Blocked | not run | Needs the person: [ACCEPTANCE.md](ACCEPTANCE.md) |
| Integration into `main`, push and branch cleanup | Blocked | | See [the handoff](../DEVELOPMENT_HANDOFF.md) |
