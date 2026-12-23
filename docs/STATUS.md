# Development status

The requirement-by-requirement record is the [completion matrix](ENGINE_COMPLETION_MATRIX.md); it is the authority when another page differs. [REQUIREMENTS.md](REQUIREMENTS.md) is an earlier summary.

Two separate questions: is it written (**implementation**), and has it been shown to work (**verification**). Verification so far is at most a unit test with stand-ins, a type check or a read of the code. Nothing has been rendered, synthesised, sent to a provider or opened in a browser, and no acceptance run has started. See [ACCEPTANCE.md](ACCEPTANCE.md).

## Checks that run by themselves

CI runs on Ubuntu, macOS and Windows on every push to `main` and every pull request: install, type check, `npm test` and plugin package validation. It renders nothing. Look at the latest run for the current commit; this page does not record results. Acceptance has its own [manual workflow](CLOUD_ACCEPTANCE.md).

## Open items

| Item | State |
| --- | --- |
| VA-001 voice add-on advisories | Lockfile overrides in place, unverified: [VA-001.md](VA-001.md) |
| Remotion licence | Free only for individuals and organisations of up to 3 people; an automated service may need its automation licence. Check before any commercial use: [third-party notices](../THIRD_PARTY_NOTICES.md) |
| 9:16 captions on existing episode scenes | By reading, two or three line captions may overlap content; not changed |
| Local approval | No sign-in locally: an agent with a shell could script the API or fake a terminal and imitate your approval |
| Two mix rules | `planMix` and the renderer's `src/timeline/audio.ts` are separate and could drift |
| Media spending record | `DRISHYAFORGE_MEDIA_BUDGET_USD` counts all time unless `DRISHYAFORGE_MEDIA_BUDGET_PERIOD` is `month` or `day` |
| Audio clean-up, proxy media, transcription, alignment | Tested with stand-ins at most; FFmpeg and the services have never run |
| Stems, custom sizes, speed ramps, chapter file | New; no render has been watched or listened to |
| Scanning uploads | No scanner ships; ClamAV is used only if you install it and set `DRISHYAFORGE_SCAN` |
| Creative defects CRE-001, CRE-002, AUD-001 to AUD-003, AGT-001, QA-001 | Not re-tested; scenario A |

## Outside what code can provide

Voices, transcription, alignment, stock and generated media need services or tools you supply; client installs, directory listings, cloud notebooks and the manual workflow need a person to try them. The package is private and unpublished.
