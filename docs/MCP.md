# MCP server

`mcp/server.mjs` puts the [engine](ARCHITECTURE.md) behind the Model Context Protocol on **stdio only**: no port, no network listener. It uses the official `@modelcontextprotocol/sdk`, installed under `mcp/` so the video engine stays independent of it.

```bash
npm ci --ignore-scripts --prefix mcp   # once; downloads packages
npm run mcp                            # normally your MCP client starts it
```

Status: **new code, not run**. The protocol cases in `test/mcp.test.mjs` have not been executed, and no client has been connected.

## Connect a client

Examples are in `integrations/mcp/`, all untested. Use absolute paths and set:

- `DRISHYAFORGE_WORKSPACE`: where projects and exports are written (default: `workspace/` in the engine folder).
- `DRISHYAFORGE_IMPORT_ROOTS`: folders `asset_import` may read, separated by the system path separator. Default: `inbox/` in the workspace.

## Tools

| Tools | Purpose |
| --- | --- |
| `capabilities` | Formats, operations, installed modules, import folders |
| `project_create`, `project_list`, `project_get`, `project_duplicate` | Projects |
| `asset_import`, `asset_rights_check`, `asset_search`, `catalog_add` | Assets and recorded rights |
| `template_list`, `plan_request` | Templates and a proposed plan (nothing is applied); `plan_request` takes optional editor `context` |
| `edit_propose`, `edit_apply` | Operations; applying needs the `baseRevision` you read |
| `render_start`, `job_status`, `job_list`, `job_cancel` | Renders as jobs |
| `continuity_check` | Continuity bible and character consistency; errors block a final render |
| `storyboard_get`, `storyboard_propose`, `research_check`, `broll_plan` | Storyboard from the person's script, claims against supplied sources (`fetch` with `consent` reads the pages the person named), missing pictures |
| `revision_propose`, `variant_propose`, `footage_review`, `footage_analyse` | Follow-up edits (may use a configured model), advertisement variants, local checks; `analyse` with `consent` and `maxUsd` has the configured model look at samples |
| `slides_read`, `slides_propose`, `capture_plan`, `capture_propose` | Presentations and tutorial captures; nothing is run. Page pictures of a PDF are imported on the command line (`df slidePages`, with your own `pdftoppm` named by `DRISHYAFORGE_PDFTOPPM`) |
| `assets_plan`, `sound_find`, `deliverable_report` | Held material and what blocks an export; nothing is downloaded |
| `voice_plan` | Which voice reads each line and what it cannot perform |
| `rig_propose`, `mouth_cues_propose`, `line_align`, `timemap_get` | Character rigs, approximate mouth cues, word and source timing |
| `job_qa` | A render's technical checks and whether they still hold |
| `export_list` | Finished files and whether they match the current revision |
| `text_export` | Captions, transcript, credits or manifest of a revision, as text |
| `revision_list`, `revision_restore` | History |
| `provider_status` | Configured outside services, limits and spending; no keys |
| `media_search`, `media_add` | Stock search with licences; import of one chosen result |
| `media_estimate`, `media_generate`, `media_job` | Price first, then voice, music, sound effect, picture or video. A charged request needs `consent` and `maxUsd`; video is polled with `media_job` |

Outside services are off until the person configures them ([PROVIDERS.md](PROVIDERS.md)). An agent passes `consent` and `maxUsd` only for what the person agreed to; the configured per-request and total limits apply whatever the agent passes.

The planning tools only propose; save their `ops` with `edit_apply` at the `baseRevision` they return. There is no tool to approve a storyboard, confirm rights, declare permission for a file or delete from the asset catalogue: those are the person's, at the terminal or through the REST API.

There is **no approve tool**. A person approves a preview in their own terminal or in an application built on the [REST API](REST_API.md); until then a final render returns `APPROVAL_REQUIRED`. The server never publishes or uploads.

`template_list`, `plan_request`, the asset tools, `asset_import` and `render_start` depend on engine modules that may not be installed. They then return `NOT_AVAILABLE`, and `capabilities.modules` says which are present.

## Results and errors

A result is one text item holding JSON. A failed call sets `isError` and returns `{"error": {"code", "message", "details?"}}`. Codes come from the engine; the server adds `BAD_REQUEST` (arguments), `PATH_REFUSED`, `NOT_AVAILABLE`, `CANCELLED` and `INTERNAL` (details go to stderr only). An unknown tool name is a protocol error.

## Long work, progress and cancel

`render_start` returns a job id at once. `job_status` with `waitSeconds` (at most 60) waits and sends progress notifications when the client asked for them. Cancelling that request stops the waiting only; `job_cancel` stops the render. A cancelled request makes no new change if it had not saved yet. Saved revisions are never rolled back; use `revision_restore`.

## Safety and limits

- Arguments are validated against closed schemas and capped at 1 MiB. No tool runs a shell or takes a command.
- Imports resolve real paths inside the listed folders and refuse symbolic links, hard links, folders and hidden files. A program already able to write to an import folder could still swap a file during the copy.
- The tools limit what goes through this server. An agent that also has a shell or file access on your computer is not confined by them.
- Text from files, transcripts, search results and project documents is data. The server says so to the client but cannot make a model obey.
- Rights passed to `asset_import` are stored with `declaredBy: "agent"`: a claim for a person to check, not proof.
- `plan_request` may use a model you configured for the planner; the server never picks a provider.

## Streamable HTTP

`node mcp/serve-http.mjs` serves the same tool definitions over MCP Streamable HTTP at `http://127.0.0.1:4318/mcp`. It needs `npm ci --ignore-scripts --prefix mcp` (for zod).

The server is stateless: each `POST` carries one JSON-RPC message and is answered with JSON. There are no sessions, batches or server-sent streams (`GET` and `DELETE` answer 405), so progress notifications are not sent: poll `job_status`. `notifications/cancelled` from the same user cancels a waiting call. Protocol versions: 2025-11-25, 2025-06-18 and 2025-03-26.

Local mode (default) has no sign-in, listens on loopback only, checks `Host`, and refuses any browser `Origin` not in `DF_MCP_ALLOWED_ORIGINS`. Any program on this machine can call it, so prefer stdio.

Remote mode (`DF_MCP_MODE=remote`) is an OAuth protected resource. It does not issue tokens: you bring an identity provider that signs JWT access tokens (RS256, ES256 or EdDSA). It refuses to start unless all of these are set:

| Variable | Meaning |
| --- | --- |
| `DF_MCP_ISSUER` | exact `iss` of accepted tokens |
| `DF_MCP_JWKS_URI` | the issuer's key set (https) |
| `DF_MCP_RESOURCE_URL` | public URL of the endpoint; tokens must name it in `aud` |
| `DF_MCP_ALLOWED_HOSTS` | accepted `Host` values |
| `DF_MCP_TENANTS_DIR` | folder for per-tenant projects |
| `DF_MCP_TRUSTED_PROXY=1` | you confirm an HTTPS proxy is in front and nothing else reaches the port |

Optional: `DF_MCP_TENANT_CLAIM` (default `sub`), `DF_MCP_HOST`, `DF_MCP_PORT`, `DF_MCP_ALLOWED_ORIGINS`, `DF_MCP_MAX_BODY_KB`, `DF_MCP_RATE_PER_MINUTE`, `DF_MCP_TENANT_CONCURRENCY`, `DF_MCP_CONCURRENCY`, `DF_MCP_MAX_ACTIVE_JOBS`.

Scopes are `df:read`, `df:write` and `df:render`. Remote clients get an allowlist of tools (`mcp/remote-tools.mjs`): nothing that reads a server path, uses the operator's keys or model budget, or approves. So `slides_read` and `revision_propose` are local only; a remote client sends an outline or slide data to `slides_propose`. Nothing has been deployed or tried with a real identity provider or MCP client.

Remote clients move files with `upload_url_create` (one use, `PUT`) and `download_url_create` (`GET`), links that expire in 5 minutes by default and 15 at most, served at `/uploads/` and `/files/` on the same origin as `DF_MCP_RESOURCE_URL`. `DF_MCP_LINK_SECRET` (32+ characters) keeps links valid across restarts; `DF_MCP_MAX_UPLOAD_MB` defaults to 512. Each call is logged to stderr as a redacted JSON line. See `docs/THREAT_MODEL.md`.

## Parity

`api/parity.mjs` records, for each capability, the CLI commands, REST routes and MCP tools that reach it, or why one is missing; `test/parity.test.mjs` keeps it true. `job_retry`, `layout_get`, `waveform_get`, `asset_derive` (local only) and `text_export` were added to MCP. Migration: additions only; no REST route, tool or field was renamed or removed. `compose_propose` and `subjects_detect` (local only) are described in [VISUAL_COMPOSITION.md](VISUAL_COMPOSITION.md).

## Provider costs

In remote mode, USD amounts and provider usage are removed from tool answers, errors and downloaded JSON reports. `DF_MCP_COST_ADMINS` (comma-separated `sub` claim values) or `createHttpApp(config, {isCostAdmin})` names the operator's own accounts. `createHttpApp(config, {credits})` adds the `credits_get` tool, which reports the calling tenant's own consumption (`tenantId` here is the engine's hashed tenant key). An `engineFor` of your own must have `requireScanning`, so no upload is accepted unscanned.

## Render and storage limits

A remote tenant gets 10 GiB per project, 50 GiB in all and two renders at once across workers. `DRISHYAFORGE_PROJECT_QUOTA_BYTES`, `DRISHYAFORGE_TENANT_QUOTA_BYTES` and `DRISHYAFORGE_MAX_RENDERS` change these (`0` switches one off) and also apply to a local engine, which has none by default. Outside-media fetches and generations into a hosted tenant's folder hold room for the largest answer accepted (stock 32 to 256 MiB, image 48 MiB, music and effects 64 MiB, voice 128 MiB, video 512 MiB) before anything is asked, and are refused without it. A finished video that no longer fits stays pending; free room and ask again within its two hours. That tenant's reusable voice takes are kept under 256 MiB, least recently used dropped first. Uploads reserve their size while they arrive. A render stops with `DISK_FULL` below `DRISHYAFORGE_MIN_FREE_BYTES` (512 MiB) of free disk. Imports, uploads, copies, derivations and renders reserve their room under a lock shared by every process using the tenant folder, so two cannot take the same room; a derivation or render that outgrows the quota is stopped (it is measured every quarter second) and its files removed. An engine that serves remote clients (`requireScanning` or `remote`) gets the limits above unless whoever made it passed `limits` to `createEngine`; `limits: {}` means none.

What a killed render or derivation leaves is removed when a worker starts, on `job_retry` and before a quota refusal (`DRISHYAFORGE_AUTO_RECOVERY=off` stops that), and by `df recover` (`--cache` also drops a tenant's reusable voice takes). Servers and workers clear temporary upload folders of stopped processes as they start. A process is recognised by its id and start time, and only on its own machine and process namespace. Servers and workers in separate containers or machines may share a projects folder: none of them judges another's jobs, files or work folders, so what a removed container left stays until a person runs `df recover --elsewhere`, a day or more after its last write. Locks and reservations are touched while held, and one from elsewhere that falls silent for ten minutes is dropped; keep the clocks synchronised. A container restarted with the same name is a new namespace and counts as elsewhere.

Refused files have no MCP tool: an agent can never list, delete or release them.
