# DrishyaForge plugin packages

Version `0.1.0-alpha.1`, engine baseline `ab0a569`. Authority for versions and prerequisites: [versions.json](versions.json).

| Package | Manifest | Client | Transport | Status |
| --- | --- | --- | --- | --- |
| [claude-code/](claude-code/README.md) | `.claude-plugin/plugin.json` + root `.claude-plugin/marketplace.json` | Claude Code | stdio | GitHub catalog ready; untested in a live client |
| [chatgpt/](chatgpt/README.md) | `plugin.json` (Agent Plugins 1.0.0) | ChatGPT desktop | stdio / remote template | Local packaging only; public directory needs hosted remote MCP and partner allowlist |
| [codex/](codex/README.md) | `plugin.json` + `.codex-plugin/plugin.json` | Codex CLI/IDE/desktop | stdio | Local packaging; untested |
| [gemini/drishyaforge/](gemini/drishyaforge/README.md) | `gemini-extension.json` | Gemini CLI | stdio | Local extension; untested |
| [mcp-client/](mcp-client/README.md) | `mcp-servers.json` | Generic MCP clients | stdio / remote template | Config templates; untested |
| [shared/](shared/README.md) | `AGENTS.md` + `CLAUDE.md` | Any coding agent | none | Reusable instructions |

All packages reuse the existing [MCP server](../../mcp/server.mjs), [engine CLI](../../engine/cli.mjs), [REST API](../../docs/REST_API.md) and [skill](../../skills/drishyaforge/SKILL.md). They do not bundle or duplicate an engine. The repository's remote MCP server (`npm run mcp:http`) is not hosted anywhere, and no package depends on it. A plugin installs only the client configuration and skill; the engine checkout (or [installed package](../../docs/INTEGRATE.md#the-package)) with its MCP dependencies is set up separately.

See [installation](../../docs/PLUGIN_INSTALLATION.md), [submission preparation](../../docs/PLUGIN_MARKETPLACE_SUBMISSION.md) and [tooling](../tooling/README.md).
