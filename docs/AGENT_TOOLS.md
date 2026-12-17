# Local agent tools

Use Node 22.18+ from a trusted checkout. No dependencies or installation required for these checks. Read AGENTS.md first. Keep CLAUDE.md as its single import. Production still requires workflow/PRODUCTION.md.

| Claude manual command | Shared guide via node tools/stage.mjs | Output |
| --- | --- | --- |
| /df-topics | Topics | Shortlist |
| /df-research | Research | Claim ledger |
| /df-storyboard | Storyboard | Timed beats |
| /df-produce | Production | Narrated formats |
| /df-capture | Capture | Demo evidence |
| /df-qa | QA | Defect list |
| /df-package | Package | Local drafts |
| /df-review | Review | Release assessment |

Append Resume to read handover guidance in the same call. Manual skills avoid automatic invocation. In Claude Code reopen the trusted project and inspect /hooks and /agents. Delegate only one unresolved question per evidence set to df-facts, df-visual, df-tests, df-security or df-strategy. These readers have no shell or web tools. Provide source excerpts to df-facts. Tool restrictions do not isolate files, so keep private work outside this checkout.

## Checks and boundaries

Run npm test for the full local suite. Run node --test test/guard.test.mjs for tooling or node --test test/studio.test.mjs for engine contracts. Use npm run typecheck with dependencies for TypeScript. Always review the staged diff and identities yourself.

For a separately authorized commit use git -c core.hooksPath=.githooks commit with your normal message arguments. This scopes both hooks to one invocation and replaces other hooks for that command. Check for existing hooks first. Do not change shared Git configuration. To inspect without committing run node tools/guard.mjs pre-commit and node tools/guard.mjs commit-msg <message-file>.

## Optional local policy

Without policy, contributors keep their own Git identity and can add co-author trailers. To restrict just one checkout, place a private df-guard.json in the directory printed by git rev-parse --absolute-git-dir. Example:

    {"identity":"Your Git Name","blockCoauthors":true}

Each field is optional. Omit identity to skip name checks, or set blockCoauthors to false to permit trailers. A malformed file blocks checks. A missing file uses contributor defaults. Recreate the policy when replacing a worktree. These checks compare author and committer names only, without email verification or authentication. The trailer switch blocks all co-authors including humans. Git hooks run only when selected. Claude settings do not change Git configuration.

## Screening limits

Pre-commit checks staged whitespace, paths, common secrets, JSON and JavaScript syntax. It rejects symlinks and unrecognized binary data. UTF-8 files have a 1 MiB limit, raised to 8 MiB under examples/<slug>/assets/. There, SVG and captions are supported along with header-checked PNG, JPEG, GIF, WebP, WAV, MP4, WebM and ID3-tagged MP3. Use simple alphanumeric, dash or underscore slugs. Private subdirectories remain blocked. A header is no assurance of validity, consent, licensing or safety. Inspect metadata, faces, captions, embedded data and source rights manually. Encoded secrets and personal data can pass. Placeholder strings may trigger detection.

Mapped changes run each relevant suite once from the trusted working tree. Unstaged tracked inputs may block checks. Tests execute local code with normal user permissions. Review before running. The staged ordinal follows git diff --cached --no-renames --name-only order.

The project PreToolUse hook screens common Bash, PowerShell and MCP actions. Exit 2 blocks, exit 0 adds no permission. onFailure requests blocking on supported runtimes. The command assumes a POSIX shell, Git and Node. Older clients, aliases, indirect invocations, alternative spellings, wrappers, generic MCP methods, disabled hooks and other clients can bypass screening. Quoted examples and dry runs may be blocked. This is not a shell parser or security boundary. Keep credentials unavailable and require review before any external action.

See [the measurement protocol](BENCHMARK.md) before reporting usage or call counts.
