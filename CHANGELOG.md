# Changelog

## Unreleased

Final-completion work (2026-12-24; type checks, unit tests with stand-ins and an install test only):

- **Changed behaviour:** rig characters in scenes without mouth cues now move their mouths; unknown `audio.mix.processing` keys fail validation; a final render is refused for a script with no bundled or project font, or for requested sound clean-up without a capable FFmpeg; new root dependencies (Noto Sans fonts, `fontkit`), so run `npm ci`.
- Optional local subject detection with reframing around subjects; bundled Latin, Devanagari, Gujarati, Arabic and Hebrew fonts and optional CJK fonts; measured wrapping, layout problem reports and per-shape composition.
- PDF and presentation pages, page capture from the CLI, REST and MCP, local transcription with whisper.cpp models, two-pass stabilisation and LUT grading through your FFmpeg.
- Hindi and Gujarati voice options (eSpeak NG, pinned Piper packs, Indic Parler-TTS), a voice plan, speech-timed lip-sync, per-scene wardrobe, more audio processing steps.
- Generated-motion requests with ComfyUI and OpenRouter adapters; source search with Wikipedia, Wikidata and SearXNG.
- Add-ons installed in the workspace, `doctor --hosted`, reworked container, devcontainer and notebooks, machine-readable benchmarks ([licence inventory](docs/LICENSE_INVENTORY.md)).

Earlier:

Written 2026-12-24. Checked with type checks, unit tests with stand-ins and an install test; no real video has been rendered ([status](docs/STATUS.md)):

- The doctor finds the bundled FFmpeg; before, it reported it missing.
- An installed package (tarball or Git URL) now compiles its compositions, inspects layout, proposes mouth cues and converts episodes, with `drishyaforge setup` and `doctor` commands.
- Converted legacy episodes are captioned in their recorded phrases, and caption files are timed from the recordings. Splitting, trimming, cutting or ramping a scene moves its actions and camera with it.
- Voice add-on: `sharp` and `tar` overridden to patched versions; synthesis not yet verified ([VA-001](docs/VA-001.md)).
- Provider costs are filtered from every hosted surface, including responses an embedding application writes itself.
- An installed package keeps the voice model and the render browser outside itself, so upgrading keeps them; hosted response filtering covers every form of `writeHead` and no longer leaves a failed answer open.
- Storage quotas are reservations shared by every process of a tenant, and stop writes that outgrow them; engines serving remote clients are limited by default. Killed renders and derivations are cleaned up (`df recover`). Refused files can be inspected, purged and, by the local owner after a fresh scan, released; hosted access needs a named quarantine administrator.
- Recovery, locks and reservations tell machines and containers sharing a projects folder apart, and never judge another's process by its id; `df recover --elsewhere` clears what a removed one left.
- Paid fetches and generations hold quota room before they are asked for, uploads reserve theirs while arriving, reusable voice takes are bounded, and the spending and routing locks are never taken from a live holder.
- Package bins (`drishyaforge`, `drishyaforge-api`, `drishyaforge-mcp`), a file allowlist and a REST client (`drishyaforge/client`).
- Manual acceptance workflow moved where GitHub can start it, with scenario and format inputs; heavy steps are opt-in. Colab and Kaggle notebooks check the Node version and keep every render behind a flag.
- `npm run setup` flags (`--light`, `--mcp`, `--dry-run`), a doctor with `--json`, FFmpeg and optional-service readiness, and a warning for old voice libraries.
- Project engine with revisions, approvals and a render queue; editing of supplied footage; motion templates.
- Command line, MCP server, portable agent skill, offline and optional model planner.
- Media checks, transcript import, cut suggestions, rights records, hosted-mode foundations.
- REST API (`npm run api`, `/api/v1`) and package exports, with hosted-mode injection and `/api/x/` extension routes. The browser studio, hosted services and deployment files are no longer in this repository.
- Model router: your own model registry, quality floors, budgets, fallback, caching and cost reporting.
- Planner editor context (selection, playhead, history) and more offline requests.
- Operations to trim and duplicate, edit one narration line or transcript segment; layer scale, rotation and sound fades; mute; caption size.
- Music ducking now follows speech across music loops; chunked rendering honours every requested format.

- Your episodes, outputs, history, preferences and cache now live in one ignored `workspace/` folder (configurable); the engine writes nothing else into the repository.
- Project logo files and local agent tools (guides, skills, commit checks).

- Publishing add-on in development: manifest, version-bound approval, local review page, simulated YouTube and email, manual LinkedIn handoff. No real publishing.
- Publishing review fixes: safer approval, cancellation, recovery and file checks, with regression tests.
- Unconnected, disabled-by-default YouTube and Gmail adapters, tested only against fake transports.
- Activation code for a first private YouTube upload: sign-in, Keychain storage, restricted network layer and dry run. Off by default; not yet run against Google.
- Video profiles for six genres, a scene registry, vertical and square shapes for dialogue scenes.
- 2D character dialogue with a voice per speaker, speaker captions and a story example.
- Faster rebuilds: sound mixed straight from files, one shared browser, narration saved line by line.
- 9:16 captions kept clear of phone app buttons.
- Scene-by-scene rendering that resumes, and a long-form benchmark (docs/LONGFORM_BENCHMARK.md).
- Optional music (off in profiles), contact-sheet and scene previews, video metadata.
- `npm run new` starts episodes with the `explainer` profile, so new videos have no music or sound effects unless asked. Existing episodes are unchanged.

## 0.1.0-alpha
First public release: rendering engine with reusable templates, local narration, subtitles, generated sound, layout and audio checks, thumbnails, YouTube and LinkedIn text checks, topic history with duplicate detection, agent instructions, optional browser capture and one example.
