# Status of the 2026-12-23 development run

Later additions (REST API, router, editor context, new operations) have pure and mocked unit tests that pass; nothing has been rendered.

Two separate questions: is it written (**implementation**), and has it been shown to work (**verification**). For all new code, verification is at most *static checked*: type check, syntax check, side-effect-free imports and a UI compile. Nothing new has run. See [ACCEPTANCE.md](ACCEPTANCE.md).

## Starting point

- `candidate/consolidation` (`a8bfcde`) plus 11 later local commits (`integration/candidate-local`, `3cf424c`), which hold the media view, portrait fixes, render jobs, providers and preflight. Its 73 passing tests are historical results for that commit only.
- The environment used: macOS on Intel, Node 24.14.0.
- Earlier episodes and renders in the two local workspaces were hashed, not opened or changed. The hash list stays in the ignored workspace.

## Requirements

| Requirement | Implementation | Where | Notes and gaps |
| --- | --- | --- | --- |
| Versioned project, revisions, approvals, job queue, CLI and programmatic API | Implemented | [ARCHITECTURE.md](ARCHITECTURE.md) | |
| Editing supplied footage: trim, split, reorder, jump cuts, crop, zoom, speed, freeze, picture-in-picture, transitions | Implemented | [TIMELINE_RENDERING.md](TIMELINE_RENDERING.md) | Transitions play over the background, not as cross-dissolves. No tracking, rotoscoping, 3D or generated footage |
| Motion design and genre templates, including product and cinematic commercial | Implemented | [TIMELINE_RENDERING.md](TIMELINE_RENDERING.md) | Text fitting is estimated; visual quality unknown |
| Transcripts | Partial | [AUDIO.md](AUDIO.md) | SRT, VTT and JSON import and cut proposals. No built-in speech recognition |
| Narration and voice direction | Partial | [AUDIO.md](AUDIO.md) | Kokoro cannot act whisper, sadness and the like; it says so. Expressive voices are an interface only |
| Audio mix, ducking, loudness | Implemented | [AUDIO.md](AUDIO.md) | Noise reduction and EQ are unsupported by the bundled ffmpeg |
| Rights-aware assets | Partial | [ASSETS_AND_RIGHTS.md](ASSETS_AND_RIGHTS.md) | One no-key adapter (Openverse), written without calling it. Stock video search: not implemented |
| MCP server, portable skill, agent integration | Implemented | [MCP.md](MCP.md), [INTEGRATE.md](INTEGRATE.md) | No real client has connected. Cross-agent run pending |
| REST API | Implemented | [REST_API.md](REST_API.md) | Unit tested with mock modules. No real upload or render has gone through it |
| Visual studio | Not in this repository | | The API is what a user interface would build on |
| Planner: offline rules, editor context, model router | Implemented | [AI_BRAIN.md](AI_BRAIN.md) | Unit tested with fakes. No model has been called |
| Scale, rotation, sound fades, mute, caption size | Implemented | [REST_API.md](REST_API.md#operations) | Type-checked and unit tested; no video rendered with them |
| Hosted mode hooks | Partial | [REST_API.md](REST_API.md#embedding-the-api-in-another-application) | The embedding application supplies sign-in, tenants and limits. Disk queue and storage only; no security review |
| Long-form reuse | Partial | [TIMELINE_RENDERING.md](TIMELINE_RENDERING.md) | Per-scene cache; the bundle is rebuilt each job. No 1, 5 or 15 minute measurement on this engine. No separate chapter manifest or continuity bible |

## Open items

| Item | State |
| --- | --- |
| VA-001 voice add-on advisories | Lockfile overrides in place, unverified: [VA-001.md](VA-001.md) |
| Remotion licence | Free only for individuals and organisations of up to 3 people; an automated service may need its automation licence. Check before any commercial use: [third-party notices](../THIRD_PARTY_NOTICES.md) |
| 9:16 captions on existing episode scenes | By reading, two or three line captions may overlap content; not changed |
| Local approval | No sign-in locally: an agent with a shell could script the API or fake a terminal and imitate your approval |
| Two mix rules | `planMix` and the renderer's `src/timeline/audio.ts` are separate and could drift |
| Asset catalog | Nothing fills it yet, so local asset search returns nothing |
| Creative defects CRE-001, CRE-002, AUD-001 to AUD-003, AGT-001, QA-001 | Not re-tested; scenario A |
