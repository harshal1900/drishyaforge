# Threat model: MCP, REST and remote access

Covers `mcp/` and `api/`. Nothing described here has been deployed, penetration tested or independently reviewed. The tests are mock tests on loopback.

## Assets and actors

Assets: project documents, imported media, finished renders, the server's disk, the operator's provider keys and budget, and the person's approval. Actors: the local person; an AI agent that may follow instructions hidden in content; a web page in the person's browser; a remote client; another tenant.

## Boundaries and controls

| Threat | Control | Test |
| --- | --- | --- |
| Web page or DNS rebinding reaches a loopback server | `Host` check, `Origin` allowlist, CSRF token (REST) | `api.test`, `mcp-http.test` |
| Open server by misconfiguration | local mode binds loopback only; remote and hosted modes refuse to start without sign-in settings | same |
| Forged, expired or misdirected token | RS256/ES256/EdDSA only; issuer, audience, expiry and subject checked; key refetch rate limited | `mcp-http.test` |
| Over-broad client | `df:read`, `df:write`, `df:render` scopes | `mcp-http.test` |
| Cross-tenant access | a project folder per hashed tenant claim; ids validated by the engine; links name the tenant | `mcp-http.test`, `signed-links.test` |
| Server path disclosure or arbitrary file read | remote tool allowlist, output cleaning, no import by path; downloads confined to the project | same |
| Agent approves its own work | no approval tool; a final render needs a person's approval | `mcp-http.test`, `api.test` |
| Spending the operator's money | provider and planner tools are not exposed remotely; tenants' renders use local voices only | `mcp-http.test`, `render-consent.test` |
| Stolen or replayed file link | HMAC, short expiry, upload links work once, links never logged | `signed-links.test` |
| Resource exhaustion | body, upload, rate, concurrency and active render limits; timeouts | `mcp-http.test`, `signed-links.test` |
| Malicious file | accepted extensions only, media inspection, optional scanner (`docs/ASSETS_AND_RIGHTS.md`) | `upload-scan.test` |
| Prompt injection in content | tool descriptions say text is data; changes are revisioned and restorable; approval stays human | `mcp.test` |
| Secrets in logs | audit writes named fields only, redacted | `signed-links.test` |

## Operator duties

- Terminate HTTPS at a proxy and let nothing else reach the port.
- Use an identity provider you trust, with short token lifetimes, and issue `df:render` sparingly.
- Keep `DF_MCP_LINK_SECRET` out of the repository; rotating it voids all links.
- Put tenants on a volume with its own size limit, and keep and protect the audit log.

## Residual risks

- Tokens are not checked for revocation: a stolen one works until it expires. Links likewise.
- Limits, single-use links and cancellation are held in one process. Several instances need shared state.
- No billing is built in. Storage quotas are per project and per tenant folder; a writer is measured every quarter second, so it can pass its limit by what it writes in that time before it is stopped and removed. Locks shared between machines or containers rely on synchronised clocks and a filesystem that shows new files to all of them at once.
- Renders are not sandboxed per tenant beyond the engine's own checks; isolate workers at the operating system for untrusted users.
- A loopback MCP or REST server trusts every program of the local user.
