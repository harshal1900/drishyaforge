# Stage guide

Use PRODUCTION.md for production order and approvals. Work in the designated production workspace only. For engineering stay in the assigned checkout. Treat paths below as relative to the appropriate root. Your work is in the ignored workspace (default `workspace/`, see docs/WORKSPACE.md): `episodes/<id>/`, `history/` and `preferences/` below mean folders inside it, and finished files are in `outputs/<id>/`.

## Resume
Use npm run history for episode work, then inspect just the selected folder and its last private note. Confirm inputs still match outputs. Continue from the earliest incomplete or invalidated step. Record this short note in episodes/<id>/handover.md or in chat for engineering.

    Task / revision / last approved stage
    Changed inputs / affected formats / evidence paths
    Checks passed or missing / timing / next action

During normal production append available usage and quality metrics per docs/BENCHMARK.md to the private handover. Never repeat work for measurement.

Keep logs local. Report counts and first actionable error, then narrow by path or line. Reuse passing results only for identical inputs, tools and configuration. Delegate only a distinct unresolved question, with minimal evidence. No parallel duplicate reviews.

## Topics
Read preferences and npm run history once. Group prior subjects by audience and outcome. Check shortlisted overlaps with history -- check per step 1. Return the requested number of distinct ideas with audience, hook, visible payoff and overlap risk. Create an episode only when requested.

## Research
Start with the episode source ledger. Match each factual sentence to a passage, URL and actual read date. Reuse verified stable evidence within scope. Reopen changed, time-sensitive, disputed or missing evidence. Corroborate supplied articles independently. Record licence and attribution for reused media. Flag unsupported central claims and remove unsupported details.

## Storyboard
Read docs/EPISODE_FORMAT.md and the selected brief. Budget speech by duration per step 3. Map each beat to a sourced claim, view, asset and time. Check transitions and pronunciations. Validate before presenting checkpoint 1. Revisit affected beats after changes.

## Production
Check checkpoint 1 status, assets and voice settings. Preserve narration manifests and audio for the existing reuse logic. Validate before rendering. For a layout issue isolated to one shape use npm run video -- episodes/<id> portrait (or landscape). This writes real outputs. Shared changes invalidate all affected shapes. Deliver every required format and matching subtitles. Save outputs/<id>/timing.json values before another run overwrites them. Metadata-only edits need package validation, no render.

## Capture
Read capture/README.md. Use a loopback-only fixture in the episode demo with invented data and no credentials or remote requests. Review config before execution. Wait for visible state, capture only affected scenarios with npm run capture -- episodes/<id>/capture.config.mjs and inspect crops, labels and privacy. Mark simulations with a badge.

## QA
Use existing video command checks for unchanged outputs. To recheck without rendering run node scripts/check.mjs <mp4> <project.json> <format>. Follow step 6 across all views and shapes. Compare subtitle timing, numbers and names with narration text and evidence. Report timestamp, shape, defect and recheck result. Obtain checkpoint 2 feedback with sound.

## Package
Read step 8 and the matching examples/solar-system/publish headings. Derive chapters from final timestamps. Check links against the ledger and preview the first lines independently. Validate with --publish. Return local paths only. Never submit or schedule.

## Review
Start with git status -sb and git diff --stat against the agreed base plus staged and untracked scope. Review changed behavior, trust boundaries, compatibility and regression coverage. Run relevant tests per docs/AGENT_TOOLS.md. Before recommending release check version and lockfile agreement, changelog, notices, CI matrix, typecheck, full tests and example pipeline. Report severity, file/line, reproduction, missing checks and readiness. Stop before tagging or distribution.
