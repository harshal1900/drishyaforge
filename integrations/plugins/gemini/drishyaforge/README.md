# Gemini CLI extension

Directory `drishyaforge` matches `gemini-extension.json` `name`. Context file: `GEMINI.md`. Launcher: `launcher.mjs`. Skill: `skills/drishyaforge/SKILL.md`. Version `0.1.0-alpha.1`.

Prerequisites: Node.js 22.18+, an engine checkout with `npm ci` and `npm ci --ignore-scripts --prefix mcp`, and a workspace outside the checkout.

Install, configure and remove:

```bash
gemini extensions install ./integrations/plugins/gemini/drishyaforge
gemini extensions config drishyaforge DRISHYAFORGE_HOME
gemini extensions config drishyaforge DRISHYAFORGE_WORKSPACE
gemini extensions update drishyaforge
gemini extensions uninstall drishyaforge
```

The manifest declares `DRISHYAFORGE_HOME` and `DRISHYAFORGE_WORKSPACE` in `settings` so Gemini CLI allowlists those variables for the extension. `launcher.mjs` forwards stdio to `$DRISHYAFORGE_HOME/mcp/server.mjs`; it does not start a separate server.

Validate: `node integrations/tooling/validate-packages.mjs`. Untested with a live Gemini CLI session; no extension gallery listing has been made.
