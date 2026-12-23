# Status of the 2026-12-23 development run

The requirement-by-requirement check is in [REQUIREMENTS.md](REQUIREMENTS.md).

Two separate questions: is it written (**implementation**), and has it been shown to work (**verification**). Verification is at most a mock test or a static check. On 2026-12-23, 131 tests in the brain, router, editing, API, timeline, templates, docs, media, outside-service, render-consent, derived-media, transcription, export and upload-check files passed with fakes, and the type check passed. The whole suite has not been run. Nothing has been rendered, synthesised, sent to a provider or opened in a browser. See [ACCEPTANCE.md](ACCEPTANCE.md).

## Starting point

- `candidate/consolidation` (`a8bfcde`) plus 11 later local commits (`integration/candidate-local`, `3cf424c`), which hold the media view, portrait fixes, render jobs, providers and preflight. Its 73 passing tests are historical results for that commit only.
- The environment used: macOS on Intel, Node 24.14.0.
- Earlier episodes and renders in the two local workspaces were hashed, not opened or changed. The hash list stays in the ignored workspace.

## Open items

| Item | State |
| --- | --- |
| VA-001 voice add-on advisories | Lockfile overrides in place, unverified: [VA-001.md](VA-001.md) |
| Remotion licence | Free only for individuals and organisations of up to 3 people; an automated service may need its automation licence. Check before any commercial use: [third-party notices](../THIRD_PARTY_NOTICES.md) |
| 9:16 captions on existing episode scenes | By reading, two or three line captions may overlap content; not changed |
| Local approval | No sign-in locally: an agent with a shell could script the API or fake a terminal and imitate your approval |
| Two mix rules | `planMix` and the renderer's `src/timeline/audio.ts` are separate and could drift |
| Asset catalog | Nothing fills it yet, so local asset search returns nothing |
| Media spending record | `DRISHYAFORGE_MEDIA_BUDGET_USD` counts all time unless `DRISHYAFORGE_MEDIA_BUDGET_PERIOD` is `month` or `day` |
| Audio clean-up, proxy media, transcription | Wired and tested with stand-ins; FFmpeg and the service have never run |
| Stems, custom sizes, speed ramps, chapter file | New; no render has been watched or listened to |
| Scanning uploads | A hook only; no scanner |
| Creative defects CRE-001, CRE-002, AUD-001 to AUD-003, AGT-001, QA-001 | Not re-tested; scenario A |
