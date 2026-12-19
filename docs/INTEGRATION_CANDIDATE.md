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
| `npm test` | 72 of 72 pass |
| `capture/compare.test.mjs` (Chromium) | **not run**: `Cannot find module 'playwright'`. `capture/package.json` lists playwright 1.66.0 but it is not installed, and installing was not allowed. Browser binaries exist in `~/Library/Caches/ms-playwright`, so installing the package is all that is missing. |
| `npm run validate` on a synthetic media fixture | pass |
| `npm run video -- <fixture> landscape` (14 s, captions only, media view with image crop and video layer) | pass; five output checks pass |
| `node scripts/preflight.mjs <fixture>` | technical preflight PASS; creative review pending |
| `npm run jobs`: job `done`, not stale; video, subtitles, metadata and timing artifact bytes and SHA-256 equal the files | pass |

The fixtures were synthetic and lived in ignored scratch outside the repository. Dependencies came from a symlink to the existing `node_modules` (identical lockfile), removed afterwards; nothing was installed.

## Not verified

Audio by ear; layout by eye in the merged build; the Chromium comparison; the portrait shape of the merged tree; a render with environment sounds.

## Failures and resolutions

- Chromium comparison: blocked as above. Resolution: run `npm --prefix capture install` (needs approval) and `node --test capture/compare.test.mjs`.
- The earlier failed provider command is not recorded in this session's history. The visual branch's own failures during development were test-fixture mistakes (a wrong argument index that wrote a stray file, since deleted, and a BSD `sed` call). Both were fixed before commit. If a different provider command is meant, please supply its text.
