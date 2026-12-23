# Setup

Needs Node 22.18 or newer and one trusted checkout of DrishyaForge. Run `node scripts/doctor.mjs` in that checkout. If it is incomplete, explain what setup downloads and ask the user before running it.

Per project, set:

| Variable | Meaning |
| --- | --- |
| `DRISHYAFORGE_HOME` | The engine checkout (a convention of this skill, for finding the CLI and server) |
| `DRISHYAFORGE_WORKSPACE` | Where this project's video work is written. A folder of its own, outside the engine checkout, ignored by the project's Git |
| `DRISHYAFORGE_IMPORT_ROOTS` | MCP only: folders files may be imported from, separated by `:` (`;` on Windows). Default: `inbox/` in the workspace |

MCP server: `node "$DRISHYAFORGE_HOME/mcp/server.mjs"` over stdio, after `npm ci --ignore-scripts --prefix "$DRISHYAFORGE_HOME/mcp"` (a download: ask first). The CLI needs no extra install. Connection examples: `$DRISHYAFORGE_HOME/integrations/README.md`.

To give an agent this skill, copy or link this folder where the agent looks for skills (Claude Code: `.claude/skills/drishyaforge/`), or name `SKILL.md` in the project's `AGENTS.md`.
