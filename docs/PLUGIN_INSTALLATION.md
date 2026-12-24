# DrishyaForge plugin installation

Status: **development packaging, not run end to end**. All packages reuse the existing local `mcp/server.mjs`, `engine/cli.mjs`, REST API and `skills/drishyaforge/`. There is no duplicate engine. The repository also has an authenticated remote MCP server (`npm run mcp:http`, [MCP.md](MCP.md)); no hosted endpoint exists, and none of these packages points at a real one. No live client connection, paid API call or marketplace submission has been performed.

## Prerequisites (all clients)

Node.js 22.18 or newer, and a DrishyaForge engine checkout outside your video project:

```bash
git clone https://github.com/harshal1900/drishyaforge.git ~/drishyaforge
cd ~/drishyaforge
npm ci
npm ci --ignore-scripts --prefix mcp
```

`npm ci` in the root installs the engine; `npm ci --ignore-scripts --prefix mcp` installs the official MCP SDK for `mcp/server.mjs`. The full `npm run setup` downloads about 1.5 GB (engine, Chromium and optional local voice) and is a separate, human-approved acceptance step.

Set two paths for every client:

- `DRISHYAFORGE_HOME` — the checkout above.
- `DRISHYAFORGE_WORKSPACE` — a folder outside the checkout for projects, cache and exports. Add it to your project's `.gitignore`.
- `DRISHYAFORGE_IMPORT_ROOTS` (optional) — system-path-separated folders that `asset_import` may read.

Only a person approves a preview; no tool bypasses `APPROVAL_REQUIRED`. Nothing is published or uploaded.

## Claude Code plugin and GitHub marketplace

The catalog is `.claude-plugin/marketplace.json` at the repository root; the plugin is `integrations/plugins/claude-code/` with `.claude-plugin/plugin.json`, `.mcp.json`, `userConfig` prompts and the `drishyaforge` skill.

```bash
claude plugin marketplace add harshal1900/drishyaforge
claude plugin install drishyaforge@drishyaforge-plugins
claude plugin validate integrations/plugins/claude-code
```

When prompted, enter the absolute engine checkout and workspace paths. To update: `claude plugin marketplace update drishyaforge-plugins` and `claude plugin install drishyaforge@drishyaforge-plugins`. To remove: `claude plugin uninstall drishyaforge@drishyaforge-plugins`, then `claude plugin marketplace remove drishyaforge-plugins`.

Alternative local test without a GitHub remote:

```bash
claude plugin marketplace add "$PWD"
claude plugin install drishyaforge@drishyaforge-plugins
claude plugin validate .claude-plugin/marketplace.json
claude plugin --plugin-dir "$PWD/integrations/plugins/claude-code"  # single-session load
```

## ChatGPT (desktop) portable plugin

Package: `integrations/plugins/chatgpt/` (Agent Plugins 1.0.0 `plugin.json`, `mcp.json`, `skills/drishyaforge/`, `launcher.mjs`). It declares `requires_local_executor: true` and a local stdio MCP server.

- Local/repo marketplace authoring: point `$REPO_ROOT/.agents/plugins/marketplace.json` or `~/.agents/plugins/marketplace.json` at the plugin folder, then install from the Plugins Directory in the ChatGPT desktop app.
- Public ChatGPT plugin directory: **prerequisite** is an externally hosted remote MCP endpoint with OAuth plus OpenAI partner allowlist for local MCP submissions. `mcp.remote.example.json` is a configurable `example.invalid` template only; it is not a working endpoint and no submission has been made. `mcp/serve-http.mjs` implements the server side; hosting it with an identity provider is up to the operator and has not been done.

Set `DRISHYAFORGE_HOME` and `DRISHYAFORGE_WORKSPACE` in the desktop app's local execution environment before using tools. Upgrade by refreshing the plugin from its marketplace; uninstall from the Plugins Directory.

## Codex portable plugin

Package: `integrations/plugins/codex/` (portable `plugin.json`, `.codex-plugin/plugin.json` compatibility manifest, `mcp.json`, `.mcp.json`, `skills/drishyaforge/`, `launcher.mjs`).

Repository-local option using `config.toml.example`:

```bash
mkdir -p .codex
cp integrations/plugins/codex/config.toml.example .codex/config.toml
# edit the absolute engine, workspace and footage paths
codex plugin marketplace add harshal1900/drishyaforge
```

Enable a local-marketplace plugin in `.codex/config.toml` with `[plugins."drishyaforge-codex@<marketplace-name>"] enabled = true`, or rely on `config.toml.example` for a direct stdio server. Upgrade: `codex plugin marketplace upgrade`; disable or remove from config to uninstall.

## Gemini CLI extension

Package: `integrations/plugins/gemini/drishyaforge/` (name matches directory, `gemini-extension.json`, `GEMINI.md`, `skills/drishyaforge/`, `launcher.mjs`). The manifest declares `DRISHYAFORGE_HOME` and `DRISHYAFORGE_WORKSPACE` in `settings` so Gemini CLI allowlists them for the extension.

```bash
gemini extensions install ./integrations/plugins/gemini/drishyaforge
gemini extensions config drishyaforge DRISHYAFORGE_HOME
gemini extensions config drishyaforge DRISHYAFORGE_WORKSPACE
gemini extensions update drishyaforge
gemini extensions uninstall drishyaforge
```

The launcher only forwards stdio to `$DRISHYAFORGE_HOME/mcp/server.mjs`; it does not start a server of its own.

## Other MCP-compatible clients

`integrations/plugins/mcp-client/mcp-servers.json` supplies a generic stdio `mcpServers` entry using `launcher.mjs`; adapt the absolute paths to your client's config format (`claude_desktop_config.json`, `settings.json`, `config.toml`, or another MCP config). `remote.example.json` is an `example.invalid` placeholder for future remote MCP, not a live endpoint. Older connection examples remain in `integrations/mcp/` and are untested.

## Reusable AGENTS.md and SKILL.md

`integrations/plugins/shared/` contains `AGENTS.md`, `CLAUDE.md` (`@AGENTS.md`), `SKILL.md` and `references/` matching `skills/drishyaforge/`. Copy `AGENTS.md` (and `CLAUDE.md` if your agent reads it) into your project, and copy or link `skills/drishyaforge/` to the location your agent scans. Skill text is validated byte-for-byte against the canonical `skills/drishyaforge/` files.

## Validate, upgrade and uninstall packages

```bash
node integrations/tooling/validate-packages.mjs
node integrations/tooling/validate-packages.mjs --json
node integrations/tooling/package-plugins.mjs
node --test integrations/tooling/test-packages.test.mjs
```

`package-plugins.mjs` writes deterministic archives and `checksums.sha256` into the gitignored `integrations/dist/`. Versioned manifests and package metadata are in `integrations/plugins/versions.json`. Upgrading means checking out a newer version of this repository, re-running validation and reinstalling the plugin/extension through the client commands above; uninstalling removes only the client registration, never the engine checkout or video workspace.
