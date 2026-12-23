# Claude Code plugin

Manifest: `.claude-plugin/plugin.json`. MCP config: `.mcp.json`. Skill: `skills/drishyaforge/SKILL.md`. Version `0.1.0-alpha.1`.

Prerequisites: Node.js 22.18+, an engine checkout with `npm ci` and `npm ci --ignore-scripts --prefix mcp`, and a video workspace outside the checkout.

Install (GitHub catalog at `.claude-plugin/marketplace.json`):

```bash
claude plugin marketplace add harshal1900/drishyaforge
claude plugin install drishyaforge@drishyaforge-plugins
```

On install, Claude Code prompts for `drishyaforge_home` and `df_workspace` (declared in `userConfig`); optionally set `df_import_roots`. The MCP server is `${user_config.drishyaforge_home}/mcp/server.mjs` over stdio with `DRISHYAFORGE_WORKSPACE` and `DRISHYAFORGE_IMPORT_ROOTS` in its environment.

Validate:

```bash
claude plugin validate integrations/plugins/claude-code
claude plugin validate .claude-plugin/marketplace.json
node integrations/tooling/validate-packages.mjs
```

Upgrade: `claude plugin marketplace update drishyaforge-plugins`, then reinstall `drishyaforge@drishyaforge-plugins`. Uninstall: `claude plugin uninstall drishyaforge@drishyaforge-plugins`, then `claude plugin marketplace remove drishyaforge-plugins`.

Untested with a live Claude Code session. No remote MCP endpoint or marketplace submission is claimed.
