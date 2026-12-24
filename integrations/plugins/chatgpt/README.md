# ChatGPT desktop plugin

Manifest: `plugin.json` (Agent Plugins 1.0.0). MCP config: `mcp.json`; remote placeholder: `mcp.remote.example.json`. Launcher: `launcher.mjs`. Skill: `skills/drishyaforge/SKILL.md`. Version `0.1.0-alpha.1`.

Prerequisites: Node.js 22.18+, an engine checkout with `npm ci` and `npm ci --ignore-scripts --prefix mcp`, and a workspace outside the checkout.

Local installation: add this folder to a repository-local or user-level plugins marketplace (`.agents/plugins/marketplace.json`) and enable `drishyaforge-chatgpt` from the ChatGPT desktop Plugins Directory. Set `DRISHYAFORGE_HOME` and `DRISHYAFORGE_WORKSPACE` in the local executor environment. `requires_local_executor` is true; `launcher.mjs` forwards stdio to `$DRISHYAFORGE_HOME/mcp/server.mjs`.

Public directory prerequisite: an externally hosted streamable-HTTP MCP endpoint with OAuth plus OpenAI partner allowlisting for local MCP submissions. `mcp.remote.example.json` uses `https://mcp.example.invalid/drishyaforge` as a configuration template only; it is not a live endpoint. The server code is `mcp/serve-http.mjs`; no endpoint is hosted.

Validate: `node integrations/tooling/validate-packages.mjs`. Upgrade: refresh the plugin from its marketplace after checking out a newer repository version. Uninstall: remove the plugin from the Plugins Directory; your engine checkout and video workspace remain intact.

Untested with a live ChatGPT client; no public directory submission has been made.
