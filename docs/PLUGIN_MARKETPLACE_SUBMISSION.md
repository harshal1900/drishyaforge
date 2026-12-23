# Plugin marketplace submission preparation

Status: **preparation only; no marketplace submission, paid API or external deployment has been performed.** Descriptions below are intentionally literal about what exists in this repository.

## Original branding and truthful description

Use only DrishyaForge's original name, MIT licence and `harshal1900` attribution. Approved short description:

> Local video creation and revision with DrishyaForge. Connects your coding agent to an installed DrishyaForge engine over stdio MCP, with human preview approval and no publishing. Requires Node.js 22.18+ and an engine checkout; no API key is needed for the engine.

Do not claim: public availability in any directory, a hosted/remote MCP endpoint, verified client compatibility, rendering QA, malware screening, or approval bypass. The MCP server and plugin packages are new and untested with live clients.

## Claude Code marketplace (GitHub-hosted, ready to register)

Manifest: `.claude-plugin/marketplace.json`; plugin: `integrations/plugins/claude-code/`.

- Register locally with `claude plugin validate .claude-plugin/marketplace.json` and `claude plugin validate integrations/plugins/claude-code`, then `claude plugin marketplace add "$PWD"` and `claude plugin install drishyaforge@drishyaforge-plugins`.
- To publish through GitHub, push this repository (owner action) so users can run `/plugin marketplace add harshal1900/drishyaforge`. Pin a reviewed ref by appending `#<tag-or-sha>`.
- Sparse paths for large clones: `[".claude-plugin", "integrations/plugins", "skills", "docs", "mcp"]`.
- Official references: `https://code.claude.com/docs/en/plugins/create-marketplace`, `https://code.claude.com/docs/en/plugins/manifest-reference`, `https://code.claude.com/docs/en/plugins/publish`.
- Anthropic's own directory requires a GitHub repository holding the plugin and a paid claude.ai plan to submit from; that submission is not part of this work package.

Manifest checks already automated in `integrations/tooling/validate-packages.mjs`: required `name`, `owner.name`, `plugins[]`, relative `./` sources, matching manifest/entry names, version parity, `userConfig` declarations for all `${user_config.*}` references, kebab-case and non-reserved names, JSON syntax and absence of embedded credentials or insecure URLs.

## ChatGPT / Codex universal plugin directory (blocked on prerequisites)

Packages: `integrations/plugins/chatgpt/` and `integrations/plugins/codex/`, both using Agent Plugins 1.0.0 manifests (`$schema: https://agent-plugins.org/schemas/1.0.0/plugin.schema.json`) and portable `mcp.json`.

Prerequisites before submission:

1. An externally hosted remote MCP endpoint with OAuth (streamable HTTP) for public directory submission, or OpenAI partner allowlisting of the submitting organization for **Desktop only** local MCP submissions. Neither exists yet; the hosted remote MCP work belongs to the core integration engineer.
2. `mcp.remote.example.json` is a configurable `example.invalid` template only. Replace it with the real HTTPS endpoint, OAuth endpoints and registration mode after the remote MCP server is implemented and reviewed.
3. Complete submission prerequisites (developer/business identity verification, privacy and terms URLs, interface copy, review of skills and tool permissions) in the OpenAI plugin submission portal.

Official references: `https://developers.openai.com/plugins/build/plugins`, `https://developers.openai.com/plugins/deploy/desktop-only`, `https://developers.openai.com/plugins/deploy/submission`.

## Gemini CLI extension gallery

Package: `integrations/plugins/gemini/drishyaforge/` with `gemini-extension.json` (`name` matching directory, `version`, `description`, `contextFileName`, `settings` allowlist, `mcpServers`). Test with `gemini extensions install ./integrations/plugins/gemini/drishyaforge` before any gallery listing. Official reference: `https://geminicli.com/docs/extensions/reference`.

## Pre-submission gate (manual, by the repository owner)

- [ ] `node integrations/tooling/validate-packages.mjs` passes.
- [ ] `node integrations/tooling/package-plugins.mjs` produces checksums; review `integrations/dist/release-manifest.json`.
- [ ] `claude plugin validate` passes for the marketplace and plugin in a real Claude Code install.
- [ ] All client connections tested in clean local sessions; revisions, jobs and approvals match the REST/CLI contract.
- [ ] Remote MCP endpoint and authentication implemented and reviewed (outstanding dependency, core team).
- [ ] Human review of marketing copy, privacy/terms pages and licence notices.
- [ ] No repository safety hooks disabled; no push, merge or submission performed by the integration worker.
