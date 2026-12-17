# Roadmap

Everything under "Next" is a plan, not a feature. No step here allows spending, installing, account connections or publishing without the owner's approval.

## Today

| Works (tested on one Intel Mac) | Untested or missing |
| --- | --- |
| Short videos from plain JSON files and npm commands | Videos over a few minutes |
| Profiles for six genres; four shapes (vertical/square: dialogue only) | Vertical/square on Windows or Linux; CI for this branch |
| Two-voice character story with captions, optional music, contact sheet, scene preview | How it sounds (needs a person), more than two characters, custom music files |
| Narration lines reused when text and voice are unchanged | Resumable or per-scene rendering, project state |

Not implemented: cinematic or generative video, acting, accurate lip-sync, sound design or mixing, a web UI, publishing, platform compliance checks.

## Rough resource estimates

**One measurement:** the 34.8 s, 1080×1350 character story rendered in 73 s on an Intel i7-8559U with 16 GB (excluding narration and checks), giving an 8.7 MB file. The figures below are straight-line extrapolation, **not tested**; other scenes and shapes will differ, and memory and temporary disk were not measured.

| Finished length | Render, one format | File size | Main quality risk |
| --- | --- | --- | --- |
| 1 min | about 2 min | about 15 MB | little beyond today |
| 5 min | about 11 min | about 75 MB | repetitive staging and voices |
| 15 min | about 30 min | about 225 MB | continuity; review effort |
| 30 min | about 1 h | about 450 MB | needs resume and per-scene checks |
| 60 min | about 2 h | about 900 MB | not sensible before steps 1–4 |

## Next, in priority order

| # | Step | Done when |
| --- | --- | --- |
| 1 | **Benchmark** (below) | Time, memory and disk measured, not guessed |
| 2 | **Chapter manifest and project state** | A project lists chapters and scenes with status; one command continues where it stopped, in any session |
| 3 | **Per-scene render with a content-addressed cache**, then join without re-encoding | Changing one line re-renders one scene; frames and sound at joins are checked |
| 4 | **Continuity bible**: cast, voices, sets, terms, timeline in one checked file | A renamed character or changed voice is reported before rendering |
| 5 | **Endings and channel presets** | See below; each preset has its own shape, captions and metadata |
| 6 | **Better craft**: entrances, walking, more sets, dedicated presentation and documentary scenes | Side-by-side review against the current proof |
| 7 | **Optional web UI** | See below |
| 8 | **Optional providers** | Off by default; works without them |

## Long-form work

A person asks once; the agent plans chapters, then works through them one at a time. State lives in files, not in a chat: what is scripted, reviewed, recorded, rendered and checked, with a hash of each input. A run that stops resumes at the first stale item. Each scene gets layout, timing, caption and loudness checks; the whole video gets a final pass. Length is limited by time, disk and review effort, and no unlimited length is claimed.

**Recommended benchmark:** render the same dialogue and explainer scenes at 1 and 5 minutes on this Mac; record narration time, render time, peak memory, temporary disk and file size per format. Then test stopping and resuming, then one 15-minute run. Attempt 30 and 60 minutes only if those scale evenly.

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
