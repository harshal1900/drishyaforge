# Generic MCP client package

`mcp-servers.json` provides a stdio `mcpServers` entry for MCP-compatible clients; `remote.example.json` is an `example.invalid` placeholder for a future hosted endpoint. Launcher: `launcher.mjs`. Skill: `skills/drishyaforge/SKILL.md`. Version `0.1.0-alpha.1`.

Prerequisites: Node.js 22.18+, an engine checkout with `npm ci` and `npm ci --ignore-scripts --prefix mcp`, and a workspace outside the checkout.

Install: copy the `mcpServers.drishyaforge` object into your client's configuration format and set the absolute path to `launcher.mjs` plus `DRISHYAFORGE_HOME` and `DRISHYAFORGE_WORKSPACE`. Older untested examples remain in `integrations/mcp/`.

Validate: `node integrations/tooling/validate-packages.mjs`. Upgrade: update the paths/manifest from a newer checkout and restart the client. Uninstall: delete the `drishyaforge` server entry from the client config.

Untested with a live client; no remote endpoint exists in this repository.
