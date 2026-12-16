# Compatibility

What has actually been run, as of v0.1.0-alpha.

## Coding agents

| Agent | Status | Evidence |
| --- | --- | --- |
| Claude Code 2.1.335 (Sonnet) | **Tested** | In a fresh clone, the one-sentence request "Create a one-minute educational video explaining the solar system." led it through research and storyboard to the first checkpoint; after one reply it produced both videos, thumbnails and publication text. Run non-interactively with a restricted list of allowed commands. |
| OpenAI Codex | Not tested | Reads `AGENTS.md`, [per its documentation](https://learn.chatgpt.com/docs/agent-configuration/agents-md). |
| Google Antigravity | Not tested | Reads `AGENTS.md`, [per its documentation](https://antigravity.google/docs/rules-workflows). |

## Operating systems

| System | Status |
| --- | --- |
| macOS 15 (Intel) | Tested: fresh clone, setup, voice, render in both formats, thumbnails, checks |
| Linux, Windows, macOS (Apple silicon) | See the [CI runs](https://github.com/harshal1900/drishyaforge/actions) for the current result. Not tried on real desktop machines. |

## Features not covered by the example

Browser capture and the `hook`, `exchange`, `code`, `architecture`, `appdemo`, `recording`, `map`, `compare` and `video` visuals were used in earlier private productions before this public packaging, but are not exercised by the public tests. Captions-only mode is experimental.
