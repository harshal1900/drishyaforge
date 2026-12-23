# REST API

`npm run api` serves the [engine](ARCHITECTURE.md) as JSON under `/api/v1` on `http://127.0.0.1:4317`. No web page is included. The code is [api/server.mjs](../api/server.mjs) and [api/api.mjs](../api/api.mjs). It is tested with mock modules only: no real upload, render or planner call has gone through it.

## Versioning

The version is in the path. Within `v1`, changes are additive: new routes, new optional request fields, new response fields, new operations and new error codes. Clients should ignore fields they do not know. Removing or renaming something, or changing what it means, needs `/api/v2`. The package is at 0.x and alpha, so treat this as the intent rather than a long-term guarantee. The project document has its own `schemaVersion`.

## Local by default

`DF_MODE` is `local` unless set. There is no sign-in, everyone is the owner, and the server refuses to listen anywhere but `127.0.0.1`, `localhost` or `::1`. Any program on your computer can call it, so it is not a security boundary against local software.

| Variable | Default | Meaning |
| --- | --- | --- |
| `DF_HOST`, `DF_PORT` | `127.0.0.1`, `4317` | Where to listen |
| `DF_MAX_UPLOAD_MB` | `2048` | Largest upload |
| `DF_MAX_ACTIVE_JOBS` | `2` | Renders at once |
| `DF_CSRF_SECRET` | random per start | Keeps sessions valid across restarts |
| `DF_ALLOWED_HOSTS` | none | Host names accepted in hosted mode |

## Sessions and writes

1. `GET /api/v1/session` returns `{mode, user, canWrite, csrf}` and sets an `HttpOnly`, `SameSite=Strict` cookie.
2. Every other call sends that cookie.
3. Writes also send `X-DF-CSRF: <csrf>`, an `Origin` equal to the server's own, and `Content-Type: application/json` (uploads excepted).

A failure is `{"error": {"code", "message", "details?"}}`. Codes are stable; messages are not. 400 is the default, with 401, 402 (`QUOTA_EXCEEDED`), 403, 404, 405, 409 (`REVISION_CONFLICT`, `STALE_APPROVAL`, `APPROVAL_REQUIRED`, `CONSENT_REQUIRED`), 413, 415, 421 (`BAD_HOST`), 429, 501 and 502.

## Routes

All paths start with `/api/v1`. `:p` is a project id, `:j` a job id.

| Method and path | Body | Returns |
| --- | --- | --- |
| `GET /session` | | session |
| `GET /capabilities` | | formats, operations, installed features, planner, limits |
| `GET /templates` | | templates |
| `GET /projects?archived=1` | | list |
| `POST /projects` | `{name, brief?}` | project |
| `GET /projects/:p` | | project with `doc`, `revision`, `hash`, `approvals`, `warnings` |
| `PATCH /projects/:p` | `{name?, archived?}` | project |
| `POST /projects/:p/duplicate` | `{name?}` | project |
| `GET /projects/:p/revisions`, `GET /projects/:p/revisions/:n` | | history |
| `POST /projects/:p/restore` | `{revision, baseRevision}` | project (a new revision) |
| `POST /projects/:p/propose` | `{ops}` | `{ops, changes, baseRevision, hash}`; saves nothing |
| `POST /projects/:p/edits` | `{ops, baseRevision, summary?, source?}` | project (a new revision) |
| `POST /projects/:p/plan` | `{request, consent?, context?}` | a proposal plus `questions`, `explanation`, `provider`; saves nothing |
| `POST /projects/:p/template` | `{templateId, options?}` | a proposal |
| `POST /projects/:p/transcript` | `{assetId, text, format}` | a proposal |
| `POST /projects/:p/cuts` | `{assetId}` | a proposal |
| `POST /projects/:p/assets` | file bytes, header `X-DF-Asset`: base64url JSON `{name, rights: {status, license?, source?, author?, consent?}}` | `{asset, reused, project}` |
| `GET /projects/:p/assets/:assetId/content` | | the file; `Range` supported |
| `GET /projects/:p/jobs` | | render jobs |
| `POST /projects/:p/jobs` | `{formats, quality, revision, confirm?}` | job; `final` needs `confirm: true` and an approved preview |
| `POST /projects/:p/jobs/:j/cancel`, `.../retry` | `{}` | job |
| `GET /projects/:p/jobs/:j/files/:name?download=1` | | rendered file |
| `POST /projects/:p/approvals` | `{kind, revision, hash, by?, confirm}` | project; needs a finished render of that revision |
| `GET /projects/:p/export/:file?revision=n` | | `captions.srt`, `captions.vtt`, `transcript.txt`, `credits.txt` or `manifest.json` |

Undo, redo and version history are `revisions` plus `restore`.

## Planning with editor context

```json
{"request": "make the selected caption bigger", "consent": false,
 "context": {"selection": {"sceneId": "s2", "layerId": "l4"}, "playheadSeconds": 7.5, "history": ["make scene 1 shorter"]}}
```

Every part of `context` is optional. `selection` may hold `sceneId`, `layerId`, `assetId` and `narrationId`. `history` is earlier requests, oldest first; the last 20 are kept. Unknown fields are refused. The same object works as `df plan <project> "<request>" --context file.json` and as the `context` argument of the MCP `plan_request` tool. What the planner understands is in [AI_BRAIN.md](AI_BRAIN.md).

`consent` must be `true` when the configured planner would send project text elsewhere.

## Operations

`propose` and `edits` take a list of operations, applied in order: all or none. Times are seconds, boxes are fractions of the frame. In `changes`, `null` removes a field, and nested objects are replaced, not merged (send the whole `captions` or `brand` object). Ids cannot be changed.

| `op` | Fields (`?` optional) | Effect |
| --- | --- | --- |
| `updateBrief` | `changes` | Brief: formats, style, captions, narration, brand and so on |
| `addScene` | `scene`, `index?` | Insert a scene |
| `removeScene` | `sceneId` | |
| `moveScene` | `sceneId`, `index` | Reorder scenes |
| `duplicateScene` | `sceneId`, `newId?`, `index?` | Copy, placed after the original unless `index` is given |
| `updateScene` | `sceneId`, `changes` | `title`, `role`, `duration`, `transitionIn` |
| `splitScene` | `sceneId`, `at`, `newId?` | Cut in two at `at` seconds into the scene |
| `trimScene` | `sceneId`, `from?`, `to?` | Keep only that part of the scene; clip positions follow |
| `cutSourceRanges` | `sceneId`, `layerId`, `ranges: [{from, to}]` | Jump cuts, in source seconds |
| `addLayer` | `sceneId`, `layer`, `index?` | Layers are drawn first to last |
| `updateLayer` | `sceneId`, `layerId`, `changes` | See the fields below |
| `removeLayer` | `sceneId`, `layerId` | |
| `moveLayer` | `sceneId`, `layerId`, `index` | Change stacking order |
| `duplicateLayer` | `sceneId`, `layerId`, `newId?`, `toSceneId?` | |
| `setNarration` | `sceneId`, `lines` | Replace a scene's lines |
| `updateNarration` | `sceneId`, `lineId`, `changes` | Edit one line: `text`, `at`, `delivery`, `voice`, `speed`, `muted`, `volume` |
| `addAudio` | `track` (`music` or `sfx`), `item` | |
| `updateAudio` | `track`, `id`, `changes` | `assetId`, `start`, `gainDb`, `fadeIn`, `fadeOut`, `loop`, `muted` |
| `removeAudio` | `track`, `id` | |
| `updateMix` | `changes` | `duckDb`, `targetLufs`, `truePeakDb` |
| `setTranscript` | `assetId`, `segments`, `source?` | Replace a transcript |
| `updateTranscriptSegment` | `assetId`, `index`, `changes` (`text`, `start`, `end`) | Caption correction; drops that segment's word timings |

Assets are added only by upload or import, never by an operation.

### Editing tasks

| Task | How |
| --- | --- |
| Trim | `trimScene` for a scene; `updateLayer` with `at`, `duration`, `in` for one layer |
| Position and size | `box: {x, y, w, h}`, or `formats: {vertical: {box}}` for one shape |
| Scale and rotation | `scale` (0.1 to 4), `rotation` (-360 to 360 degrees), around the centre of the box. A scaled or rotated layer may cross safe edges or captions |
| Volume and mute | Clip layer: `volume` (0 to 2), `muted`. Narration line: the same. Music or effect: `gainDb` (-60 to 12), `muted` |
| Sound fades | `fadeIn`, `fadeOut` in seconds, on a clip layer (0 to 30) or a music or effect item |
| Picture animation | `enter`, `exit: {type, seconds, easing}` |
| Caption text | Captions come from narration lines (`updateNarration`) and transcripts (`updateTranscriptSegment`) |
| Caption size and on/off | `updateBrief` with `captions: {enabled, size}`; `size` 0.5 to 2, one setting for all captions |

The new scale, rotation, fade, mute and caption-size fields type-check and their calculations are unit tested. **No video has been rendered with them.**

## Embedding the API in another application

```js
import {configure, createApiServer} from 'drishyaforge/api';
const config = await configure(process.env, {hosted});
createApiServer(config, {uiDir, extension}).listen(config.port, config.host);
```

`uiDir` serves `index.html`, `app.js` and `app.css` from the same origin.

**Hosted mode** (`DF_MODE=hosted`) refuses to start without all of: `DF_ALLOWED_HOSTS` and a `hosted` object with

| Member | Contract |
| --- | --- |
| `authenticate(req)` | `{tenantId, userId, role}` or null. Roles `owner`, `admin` and `editor` may write |
| `engineFor(tenantId)` | An engine over that tenant's own folder |
| `entitlements.check(user, action, details)` | `{allowed, reason?}`, asked before `render` and `upload` |
| `secureCookies` | must be `true` (serve over HTTPS) |
| `plan(tenantId, projectId, request, {consent, context})` | optional; replaces the built-in planner call so the application can apply its own model policy |
| `startWorkers` | optional; `false` leaves jobs queued for separate workers |

**Extension routes.** `extension({req, res, url, user, csrf, canWrite, engine})` answers paths under `/api/x/`, after the host, sign-in, CSRF and write-role checks. It returns a JSON value, returns `undefined` for 404, or writes `res` itself. Anything needing more than "may edit projects" it must check itself.

The engine provides no accounts, storage service or security review of a deployment. Those are the embedding application's job.

## Hooks for an embedding application

- `webhook(context)` answers `/api/hooks/...` with no sign-in, session or CSRF check. It must verify every request itself and limit the body it reads.
- `hosted.recordDownload(user, {projectId, jobId, name, bytes, range})` is called before a render file is sent.
- `RATE_LIMITED` answers 429 and `NOT_ENTITLED` answers 403, including a rate limit raised during sign-in.
