# Roadmap

Everything under "Next" is a plan, not a feature. No step here allows spending, installing, account connections or publishing without the owner's approval.

## Before the first public release (target 2026-12-27)

Verify voice synthesis or ship without the add-on, run cloud acceptance, and decide the package version and `private` flag. Details: [release readiness](ENGINE_COMPLETION_MATRIX.md#release-readiness). Everything below the table is for later.

## Today

The table describes the older episode pipeline, as tried on one Intel Mac at earlier commits. The project engine (timeline, revisions, rigs, REST, MCP, plugins) is written and unit-tested but has never rendered a real video; see the [completion matrix](ENGINE_COMPLETION_MATRIX.md).

| Episode pipeline: tried | Never tried on any code |
| --- | --- |
| Short videos from plain JSON files and npm commands | A project-engine render, at any length |
| Profiles for six genres; four shapes (vertical/square: dialogue only) | Vertical/square on Windows or Linux |
| Two-voice character story with captions, optional music, contact sheet, scene preview | Real providers, local transcription or alignment, speech-driven lip-sync |
| Narration reused when unchanged; scene-by-scene rendering that resumes (`scripts/chunks.mjs`) | Cloud notebooks, the manual acceptance workflow, plugin installs in real clients |

Written since but never run: subject detection, per-scene wardrobe, speech-timed lip-sync, requests to a video model for generated motion ([matrix](ENGINE_COMPLETION_MATRIX.md)).

Not implemented: generative acting, a web UI in this repository, real publishing, platform compliance checks.

The next step is the deferred [acceptance plan](ACCEPTANCE.md), starting with the animated story; what it finds sets the order of the work below. Some items below are already partly written for the project engine, which the matrix records.

## Resource estimates

Measured at 1 and 5 minutes, and estimated beyond, in [LONGFORM_BENCHMARK.md](LONGFORM_BENCHMARK.md).

## Next, in priority order

| # | Step | Done when |
| --- | --- | --- |
| 1 | **Audio polish**: ducking now follows the video clock across music loops; still to run at 15 minutes and listen | Music stays lowered under all speech |
| 2 | **Chapter manifest and project state** | A project lists chapters and scenes with status; one command continues where it stopped, in any session |
| 3 | **Per-scene render with a content-addressed cache**, then join without re-encoding | Changing one line re-renders one scene; frames and sound at joins are checked |
| 4 | **Continuity bible**: cast, voices, sets, terms, timeline in one checked file | A renamed character or changed voice is reported before rendering |
| 5 | **Endings and channel presets** | See below; each preset has its own shape, captions and metadata |
| 6 | **Better craft**: entrances, walking, more sets, dedicated presentation and documentary scenes | Side-by-side review against the current proof |
| 7 | **Optional web UI** | See below |
| 8 | **Optional providers** | Off by default; works without them |

## Long-form work

A person asks once; the agent plans chapters, then works through them one at a time. State lives in files, not in a chat: what is scripted, reviewed, recorded, rendered and checked, with a hash of each input. A run that stops resumes at the first stale item. Each scene gets layout, timing, caption and loudness checks; the whole video gets a final pass. Length is limited by time, disk and review effort, and no unlimited length is claimed.

## Optional web UI

A local page over the same files and commands: short brief, genre preset, advanced settings, script review, contact sheet and preview approval, job progress, revisions, export and per-platform rules. The command line and agent use stay first-class; the page stores nothing the files do not.

## Channel presets (files only, no connections)

| Channel | Starting point, to be checked against current official rules |
| --- | --- |
| LinkedIn tutorials | 4:5, captions on, post text |
| YouTube long / short | 16:9 with chapters / 9:16 |
| Instagram Reels, Facebook stories | 9:16, large captions kept clear of the app's buttons |

Any future publishing adapter needs the official API verified, narrow authorisation and a person's approval each time.

## Quality targets

To be adopted and measured, not yet met: no clipped or overlapping speech; loudness within each platform preset; captions within 0.3 s and readable on a phone; no text outside safe areas; no visual jumps at joins; every fact sourced; every asset with a licence record; a person approves script, preview and final. Creative quality (voice acting, timing, art) is judged by people with a short scoring sheet.

Professional cinematic generation, performance, lip-sync and distribution compliance would need better assets and possibly more hardware, cloud rendering or a provider you supply. Compare cost and licence first; add nothing without approval.

## Bring your own model and accounts

Planning stays agent-neutral. Keys and social credentials belong in the operating system's secure store or ignored local files, never in the repository, logs or videos. Personal media stays in ignored folders.

## DrishyaForge ending

Planned default for the official build: a short animated end card and an original sonic logo, separate from background music, generated by our own code so its rights are clear. A silent version with the same words on screen is the accessible alternative, and a setting turns either off. MIT lets anyone remove branding from a fork or cut it from a video, and we will not add DRM or extra licence terms. A plain note can ask for attribution and say how the name may be used; trademark protection is a separate legal question for a lawyer.
