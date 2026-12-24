# Development status

The requirement-by-requirement record is the [completion matrix](ENGINE_COMPLETION_MATRIX.md), which tracks source, dependencies and runtime acceptance separately now 53 rows implemented in source and 2 partial (container and notebooks, never run), and has the [release-readiness list](ENGINE_COMPLETION_MATRIX.md#release-readiness); it is the authority when another page differs. [REQUIREMENTS.md](REQUIREMENTS.md) is an earlier summary.

Two separate questions: is it written (**implementation**), and has it been shown to work (**verification**). Verification so far is at most a unit test with stand-ins, a type check or a read of the code. Nothing has been rendered, synthesised, sent to a provider or opened in a browser, and no acceptance run has started. See [ACCEPTANCE.md](ACCEPTANCE.md).

## Checks that run by themselves

CI runs on Ubuntu, macOS and Windows on every push to `main` and every pull request: install, type check, `npm test`, a packed-install test that compiles the compositions, plugin package validation, an install-and-import check of the voice add-on and a tiny PDF through the PDF add-on (on Linux also the stabilisation and LUT command lines); Linux jobs repeat the install test on Node 22.18 and build the container. CI has not yet run on the final-completion work. It renders nothing. Look at the latest run for the current commit; this page does not record results. Acceptance has its own [manual workflow](CLOUD_ACCEPTANCE.md).

## Open items

| Item | State |
| --- | --- |
| VA-001 voice add-on advisories | Patched overrides audit clean, install and import; synthesis output unverified: [VA-001.md](VA-001.md) |
| Remotion licence | Free only for individuals and organisations of up to 3 people; an automated service may need its automation licence. Check before any commercial use: [third-party notices](../THIRD_PARTY_NOTICES.md) |
| 9:16 captions on existing episode scenes | By reading, two or three line captions may overlap content; not changed |
| Local approval | No sign-in locally: an agent with a shell could script the API or fake a terminal and imitate your approval |
| Preview mix | Renders are mixed by FFmpeg from `planMix`; player previews use `src/timeline/audio.ts` and could drift |
| Media spending record | `DRISHYAFORGE_MEDIA_BUDGET_USD` counts all time unless `DRISHYAFORGE_MEDIA_BUDGET_PERIOD` is `month` or `day` |
| Subject detection, fonts, composition, capture, PDF, stabilisation, voices, lip-sync, video generation, source search | Source and tests with stand-ins; never run on real media, models or services |
| Audio clean-up, proxy media, transcription, alignment | Tested with stand-ins at most; FFmpeg and the services have never run |
| Stems, custom sizes, speed ramps, chapter file | New; no render has been watched or listened to |
| Storage quotas and recovery | Unit tests pass in CI on three systems. A writer can overshoot by 250 ms of writing; shared folders need synchronised clocks |
| Package | `private`, 0.1.0-alpha; tarball and Git installs only |
| Scanning uploads | No scanner ships; ClamAV is used only if you install it and set `DRISHYAFORGE_SCAN` |
| Creative defects CRE-001, CRE-002, AUD-001 to AUD-003, AGT-001, QA-001 | Not re-tested; scenario A |

## Outside what code can provide

Voices, transcription, alignment, stock and generated media need services or tools you supply; client installs, directory listings, cloud notebooks and the manual workflow need a person to try them. The package is private and unpublished.
