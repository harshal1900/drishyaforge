# Requirements check (2026-12-23)

The development requirements for the open engine, checked against the code. Requirements for applications built on the engine are tracked with those applications.

**Status:** Implemented (code is there and connected), Partial (some of it), Not implemented, Blocked (needs something only a person can provide).
**Checked by:** *mock* = a unit test with fakes passed in this pass; *static* = read, type check or syntax check only; *not run* = nothing executed. Nothing has been rendered, synthesised, sent to a provider or opened in a browser, so no row means "works for real".

## Engine and editing

| Requirement | Status | Checked | Notes |
| --- | --- | --- | --- |
| One versioned project, revisions, restore, hash-bound approvals | Implemented | mock | |
| Render jobs: queue, cancel, retry, progress | Implemented | mock | With a fake renderer |
| CLI and programmatic API | Implemented | mock, static | CLI commands mostly static |
| Import with checks, originals never changed | Implemented | mock, static | Real probing not run |
| Trim, split, reorder, jump cuts, crop, zoom, speed, freeze, picture-in-picture | Implemented | mock | Speed ramps are stepped (`speedRamp`), one clip without narration |
| Transitions, including crossfade | Implemented | mock | Never watched |
| Position, scale, rotation, type and caption styles, resolution and frame rate | Implemented | mock | |
| Waveforms and layer boxes for editors | Implemented | mock | |
| Four frame shapes, responsive layout, safe areas | Implemented | mock | A format can have its own size, short side 720 to 1080 (`setExport` `sizes`). Text fitting is estimated; custom sizes never seen |
| Genre templates, product ad and cinematic commercial | Implemented | mock | Templates produce operations; look unreviewed |
| Kinetic text, callouts, diagrams, characters, parallax | Implemented | static | No tracking, rotoscoping, 3D or generated footage |
| MP4 export, poster, SRT, VTT, transcript, credits, manifest | Implemented | mock | Stems per kind of sound (`setExport` `stems`), before loudness correction |
| Per-scene cache, resume, pruning | Partial | mock | The bundle is rebuilt each job; 1, 5 and 15 minute timings unmeasured |
| Chapter manifest and continuity bible | Partial | mock | `chapters.json` lists scene times and what recurs; there is no authored continuity bible |
| Proxy and normalised working media | Implemented | mock | `deriveAsset` and REST `derive`; FFmpeg never run |

## Speech and sound

| Requirement | Status | Checked | Notes |
| --- | --- | --- | --- |
| Narration with the local voice, per-line voice, speed and delivery | Implemented | static | The local voice reports what it cannot perform |
| Expressive narration through outside services, with fallback | Implemented | mock | Request shapes read from documentation, never sent |
| Transcript import and correction, cut proposals | Implemented | mock | |
| Speech recognition | Implemented | mock | An OpenAI-compatible service or local server, with consent, price and credit hook; never called. Its hosted default model `whisper-1` is listed as ending 2027-02-26. No recogniser is bundled |
| Forced alignment of a known script | Not implemented | static | |
| Tracks, gain, fades, mute, ducking, loudness target | Implemented | mock, static | Never listened to |
| Noise reduction, EQ, compression | Partial | mock | Noise reduction and EQ are wired (`derive` `cleanup`) but need your own FFmpeg (`deps.ffmpeg`, `deps.filters`); no compressor |

## Assets, providers and the planner

| Requirement | Status | Checked | Notes |
| --- | --- | --- | --- |
| Rights record on every asset, attribution, commercial and no-derivative checks | Implemented | mock | A declaration, not proof |
| Correcting a rights record | Implemented | mock | Person only, through the API; no operation or MCP tool |
| Stock search and import (Openverse, Pexels, Pixabay) | Implemented | mock | Never called. Thumbnails are fetched by the server. Freesound and Wikimedia Commons: not implemented |
| Voice, music, sound effect, picture and video adapters with consent, price and limits | Implemented | mock | Never called |
| Spending bounded across retries, polling and failures; optional billing hook | Implemented | mock | Kept per record folder (one per customer when hosted) and per `total`, `month` or `day` |
| Planner: offline rules, editor context, OpenRouter and direct or local models, budgets, escalation | Implemented | mock | No model has been called |

## Interfaces, safety and delivery

| Requirement | Status | Checked | Notes |
| --- | --- | --- | --- |
| REST API with CSRF, host and body limits; hosted mode fails closed | Implemented | mock | No security audit |
| MCP server, portable skill, AGENTS.md, quick start | Implemented | static | No real client has connected |
| Upload checks: extension, declared type, signature | Implemented | mock | |
| Malware and moderation scanning | Partial | mock | A fail-closed hook; no scanner ships |
| Mock publishing with approval safeguards | Implemented | static | Tests exist, not run in this pass |
| Browser studio | Outside this repository | | Built on the REST API |
| One-command setup and doctor | Implemented | not run | |
| Licence inventory and notices | Implemented | static | [THIRD_PARTY_NOTICES](../THIRD_PARTY_NOTICES.md) |
| Official Remotion agent plugin | Implemented | static | Installed on the development machine as `remotion@remotion` 4.0.560 (the engine pins 4.0.550); not vendored or declared here |
| VA-001 voice add-on advisories | Partial | static | Overrides unverified: [VA-001.md](VA-001.md) |
| Cross-agent consistency run | Not implemented | not run | Needs separate real sessions |
| Acceptance: tests, renders, listening, creative review | Blocked | not run | Needs the person: [ACCEPTANCE.md](ACCEPTANCE.md) |
| Integration into `main`, push and branch cleanup | Blocked | | Merge and push need the person; CI renders on push to `main`, so skip it until acceptance |
