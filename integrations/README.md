# Using DrishyaForge from other projects

- [quickstart/](quickstart/README.md): a text-only example project with agent instruction files and example operations.
- [plugins/](plugins/README.md): versioned plugin and extension packages (Claude Code, ChatGPT, Codex, Gemini CLI, generic MCP clients, shared agent instructions), plus [installation](../docs/PLUGIN_INSTALLATION.md) and [submission preparation](../docs/PLUGIN_MARKETPLACE_SUBMISSION.md).
- [cloud/](cloud/README.md): development-only cloud acceptance infrastructure ([guide](../docs/CLOUD_ACCEPTANCE.md)).
- [tooling/](tooling/README.md): package validation and deterministic packaging scripts.
- `mcp/`: connection settings to adapt. All are **untested** with the named client.

| File | For |
| --- | --- |
| `mcp/claude-code.mcp.json` | Claude Code: `.mcp.json` in your project |
| `mcp/claude-desktop.json` | Claude Desktop: merge into `claude_desktop_config.json` |
| `mcp/gemini-settings.json` | Gemini CLI: merge into its `settings.json` |
| `mcp/codex-config.toml` | Codex: merge into its `config.toml` |

For Codex, Gemini or another agent without the MCP server, copy the text of `quickstart/AGENTS.md` into the instruction file that agent reads (for example `AGENTS.md` or `GEMINI.md`).
