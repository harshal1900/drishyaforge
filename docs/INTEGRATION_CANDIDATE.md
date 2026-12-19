# Local integration candidate

Local only. Not pushed, not merged to main. **VA-001 is open and independent acceptance is pending.**

## Inputs (verified SHAs)

| Part | Branch | Tip |
| --- | --- | --- |
| Baseline | `candidate/consolidation` | `a8bfcde956c845ca9ff7a4992886e54fbad3079a` |
| Production engine (classroom, synchronized audio, preflight) | `upgrade/production-engine` | `9dba9f4425151ce46766a8b017573a96d4b7b791` |
| Visual engine (media view, render jobs, local providers) | `upgrade/visual-engine` | `ca39b2aac6a2e852e61369e6613fba6fc1a76551` |

Both stacks descend from the baseline. Their changed files do not overlap and neither changes `package.json` dependencies or the lockfile. Merged in that order with `--no-ff`, no conflicts. Both source branches and the canonical checkout were left untouched, and all worktrees were clean (one unrelated worktree, `agent-optimization`, has one uncommitted change).

## Checks run on the merged tree

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | pass |
| `npm test` | 73 of 73 pass (includes the new docs-path test) |
| `capture/compare.test.mjs` (Chromium) | pass, 3 shapes (portrait, vertical, landscape). Run from this checkout with Playwright 1.66.0 (matches `capture/package-lock.json`) borrowed through `NODE_PATH` from the canonical checkout's ignored `capture/node_modules`, and Chromium 160.0.8195.19 (revision 1259) from `~/Library/Caches/ms-playwright`; macOS 15.8.1 x86_64, Node 24.14.0. Nothing installed. |
| `npm run validate` on a synthetic media fixture | pass |
| `npm run video -- <fixture> landscape` (14 s, captions only, media view with image crop and video layer) | pass; five output checks pass |
| `node scripts/preflight.mjs <fixture>` | technical preflight PASS; creative review pending |
| `npm run jobs`: job `done`, not stale; video, subtitles, metadata and timing artifact bytes and SHA-256 equal the files | pass |

The fixtures were synthetic and lived in ignored scratch outside the repository. Dependencies came from a symlink to the existing `node_modules` (identical lockfile), removed afterwards; nothing was installed.

## Not verified

Audio by ear; layout by eye in the merged build; the Chromium comparison; the portrait shape of the merged tree; a render with environment sounds.

## Closeout review (read-only unless stated)

- Commits since the baseline: 10, all authored and committed by `harshal1900` with the GitHub no-reply address, no co-author or generator trailers.
- Files: 32 changed. None under `episodes/`, `history/`, `preferences/`, `workspace/`, `outputs/`, no `.env*`, keys or local settings. A scan of added lines for credential patterns and personal paths found only the redaction code and its tests, which use made-up values.
- Docs: `README.md`, `AGENTS.md`, `workflow/*.md` pointed at `docs/WORKSPACE.md`, which has never existed (also on the baseline). Added it, plus `test/docs.test.mjs`, which fails on any dangling link, `npm run` name or repository path in Markdown.
- Added `scripts/acceptance-fixture.mjs`, which writes a small synthetic media episode so an acceptor can reproduce the render, preflight and job checks. Its first run produced a corrupt picture (a bug in the script's own writer), the render failed and a `failed` job was recorded correctly; fixed before commit.
- Failed job records contain the failing command, including local absolute paths. They stay in the ignored workspace; strip them before sharing a record.

## Failures and resolutions

- Chromium comparison was blocked in the first pass (`Cannot find module 'playwright'`); resolved by reusing the already-installed package as described above.
- Missing `docs/WORKSPACE.md`: added.
- The earlier failed provider command is not recorded in this session's history. The visual branch's own failures during development were test-fixture mistakes (a wrong argument index that wrote a stray file, since deleted, and a BSD `sed` call), fixed before commit. If a different provider command is meant, please supply its text.

Evidence for the pre-TTS state is kept outside the repositories at `drishyaforge-worktrees/integration-evidence/2026-12-19-pre-tts/`. Fresh-clone steps: [ACCEPTANCE.md](ACCEPTANCE.md).
