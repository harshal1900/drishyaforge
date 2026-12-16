# Compatibility

What has actually been run, as of v0.1.0-alpha.

## Coding agents

| Agent | Status | Evidence |
| --- | --- | --- |
| Claude Code 2.1.335 (Sonnet) | **Tested** | In a fresh clone, the one-sentence request "Create a one-minute educational video explaining the solar system." led it through research and storyboard to the first checkpoint; after one reply it produced both videos, thumbnails and publication text. Run non-interactively with a restricted list of allowed commands. |
| OpenAI Codex | Not tested | Reads `AGENTS.md`, [per its documentation](https://learn.chatgpt.com/docs/agent-configuration/agents-md). |
| Google Antigravity | Not tested | Reads `AGENTS.md`, [per its documentation](https://antigravity.google/docs/rules-workflows). |

## Operating systems

The full example (setup, voice, both formats, thumbnails, checks) passed on each of these.

| System | Where |
| --- | --- |
| macOS 15, Intel | a real computer, from a fresh clone |
| Ubuntu, Windows Server, macOS (Apple silicon) | [GitHub Actions](https://github.com/harshal1900/drishyaforge/actions), Node 24 |

The CI videos were checked automatically but not watched: Linux and Windows use fallback fonts, so look at your own output. No agent has been tried on Linux or Windows.

## Features not covered by the example

Browser capture and the `hook`, `exchange`, `code`, `architecture`, `appdemo`, `recording`, `map`, `compare` and `video` visuals were used in earlier private productions before this public packaging, but are not exercised by the public tests. Captions-only mode is experimental.
