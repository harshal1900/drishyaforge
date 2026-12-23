# Codex portable plugin

Manifests: `plugin.json` (Agent Plugins 1.0.0) and `.codex-plugin/plugin.json` (compatibility). MCP configs: `mcp.json`, `.mcp.json`, `config.toml.example`. Launcher: `launcher.mjs`. Skill: `skills/drishyaforge/SKILL.md`. Version `0.1.0-alpha.1`.

Prerequisites: Node.js 22.18+, an engine checkout with `npm ci` and `npm ci --ignore-scripts --prefix mcp`, and a workspace outside the checkout.

Local installation:

```bash
mkdir -p .codex
cp integrations/plugins/codex/config.toml.example .codex/config.toml
```

Edit the absolute engine and workspace paths in `.codex/config.toml`. To load as a plugin instead, add this repository to the Codex plugin marketplace and enable the `drishyaforge-codex` entry. No hosted remote endpoint or credentials are used; `launcher.mjs` forwards stdio to `$DRISHYAFORGE_HOME/mcp/server.mjs`.

Validate: `node integrations/tooling/validate-packages.mjs`. Upgrade: update the marketplace or refresh the repository checkout and re-copy `config.toml.example`. Uninstall: disable or remove the `.codex/config.toml` entry and disable the plugin in Codex settings.

Untested with a live Codex client; no public directory submission has been made.
