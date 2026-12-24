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
| `GET /capabilities` | | formats, operations, fonts, export presets, installed features, planner, limits (see [Capabilities](#capabilities-for-editors)) |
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
| `PATCH /projects/:p/assets/:assetId` | `{rights: {status, license?, source?, author?, consent?}, baseRevision}` | project (a new revision). For a person correcting a record; there is no operation or MCP tool for it |
| `GET /projects/:p/assets/:assetId/content` | | the file; `Range` supported |
| `GET /projects/:p/media/thumbnail?ref=` | | a search result's small picture, fetched by the server |
| `GET /projects/:p/assets/:assetId/waveform?buckets=n` | | sound peaks ([Waveforms](#waveforms)) |
| `POST /projects/:p/assets/:assetId/derive` | `{type, options?}` | `cleanup`, `normalize`, `extract-audio` make a new asset; `proxy` a preview copy, served by `content?proxy=1` |
| `GET /projects/:p/layout?format=f&time=t&revision=n` | | each layer's on-screen box ([Layer boxes](#layer-boxes-for-direct-manipulation)) |
| `GET /projects/:p/storyboard` | | `{revision, storyboard, cues, approval: {state, hash}}` |
| `POST /projects/:p/storyboard` | `{script?, topic?, assetIds?, replace?, genre?, style?, formats?, targetSeconds?, narration?}` | a proposal from the person's script; saves nothing |
| `POST /projects/:p/storyboard/approvals` | `{hash, by?, confirm}` | the person's approval of the storyboard with that hash |
| `POST /projects/:p/research` | `{sources?, claims?, script?}` | claims, citations, problems |
| `POST /projects/:p/broll` | `{intent?, perMoment?}` | moments without a picture, candidates, requests, `ops` |
| `POST /projects/:p/revise` | `{request, target?, context?, consent?}` | a targeted proposal; a model is asked only with `consent` and never in hosted mode |
| `POST /projects/:p/variants` | `{variant, script?, assetIds?, template?, voice?, bpm?, replace?}` | a proposal |
| `POST /projects/:p/review` | `{jobId?, sceneIds?, round?}` | local findings; nothing is sent or applied |
| `GET /projects/:p/assets/:assetId/footage` | | recorded facts and words of a clip |
| `POST /projects/:p/slides` | one of `{outline}`, `{slides}`, `{file: {name, data}}` (base64, within the 4 MB body), plus `images?` | a proposal |
| `POST /capture`, `POST /projects/:p/capture` | `{episode, url?, scenarios?, terminal?, allowRemote?}`; `{manifest, assets?, captions?}` | capture settings (nothing is run); a proposal |
| `POST /projects/:p/asset-plan` | `{needs: [{id, query, kind}], intent?}` | held material per need |
| `POST /projects/:p/sound` | `{mood, type?, minSeconds?}` | held music or ambience |
| `GET /projects/:p/deliverable?use=&modify=` | | what is cleared for that use and what blocks the rest |
| `POST /projects/:p/assets/:assetId/confirmations` | `{use, accepts, note, permission?, by?, confirm}` | the person's recorded statement, not proof |
| `POST /projects/:p/rigs` | `{rig, replace?}` (the rig file's text) | a proposal |
| `GET /projects/:p/voice-plan` | none | per line: language, voice service, unsupported direction; and what each language offers |
| `POST /projects/:p/mouth-cues` | `{timings: {lineId: words or timing text}}` | a proposal of approximate mouth cues |
| `POST /projects/:p/align` | `{lineId, timings}` | the line's words with times |
| `GET /projects/:p/assets/:assetId/timemap` | | where source times land after the edit |
| `GET /projects/:p/jobs` | | render jobs |
| `POST /projects/:p/jobs` | `{formats, quality, revision, confirm?, mediaConsent?, maxMediaUsd?}` | job; `final` needs `confirm: true` and an approved preview. The two media fields matter only where customer credits are required ([providers](PROVIDERS.md)) |
| `GET /providers` (local only), `GET /projects/:p/providers` | | configured outside services, limits, amount spent; no keys |
| `POST /projects/:p/media/search` | `{query, provider?, kind?, limit?, consent?}` | stock results with their licences; downloads nothing |
| `POST /projects/:p/media` | `{ref, consent?}` | downloads one search result and imports it: `{asset, revision, reused}` |
| `POST /projects/:p/generate/estimate` | the generate body without `consent` and `maxUsd`, or `{kind: "narration"}` | `{estimatedUsd, provider, ...}`; sends nothing |
| `POST /projects/:p/generate` | `{kind, prompt, provider?, seconds?, aspect?, instrumental?, loop?, voice?, delivery?, speed?, consent?, maxUsd?}` | the imported asset, or `{state: "pending", jobId}` for video. A charged request needs `consent` and `maxUsd` of at least the estimate |
| `POST /projects/:p/generate/jobs/:jobId` | `{consent?}` | looks once at a pending video; imports it when finished |
| `POST /projects/:p/jobs/:j/cancel` | `{}` | job |
| `POST /projects/:p/jobs/:j/retry` | `{mediaConsent?, maxMediaUsd?}` (consent is asked again) | new job, `resumedFrom` the old one |
| `GET /projects/:p/jobs/:j/qa` | | `{jobId, revision, hash, current, valid, changed, report}` |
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
| `setTransition` | `sceneId`, `type?`, `seconds?`, `audio?` | How this scene arrives; `type: null` or `"cut"` removes it |
| `splitScene` | `sceneId`, `at`, `newId?` | Cut in two at `at` seconds into the scene |
| `trimScene` | `sceneId`, `from?`, `to?`, `allowRemoval?` | Keep only that part of the scene; clip positions follow. Refused if narration would be lost, unless `allowRemoval` is true |
| `cutSourceRanges` | `sceneId`, `layerId`, `ranges: [{from, to}]` | Jump cuts, in source seconds |
| `addLayer` | `sceneId`, `layer`, `index?` | Layers are drawn first to last |
| `updateLayer` | `sceneId`, `layerId`, `changes` | See the fields below |
| `removeLayer` | `sceneId`, `layerId` | |
| `moveLayer` | `sceneId`, `layerId`, `index` | Change stacking order |
| `duplicateLayer` | `sceneId`, `layerId`, `newId?`, `toSceneId?` | |
| `setTransform` | `sceneId`, `layerId`, `format?`, `box?`, `crop?`, `focus?`, `scale?`, `rotation?`, `opacity?`, `fit?` | Position, size, angle, cropping |
| `setTextStyle` | `sceneId`, `layerId`, `style` | Type of one text layer |
| `setCaptionStyle` | `changes` | Look of all captions |
| `setAnimation` | `sceneId`, `layerId`, `enter?`, `exit?` | Animation type, length, easing |
| `setZoom` | `sceneId`, `layerId`, `keys` | Camera move on a picture or clip |
| `freezeFrame` | `sceneId`, `layerId`, `at` | Hold the picture shown `at` seconds into the scene; `null` plays it |
| `setExport` | `resolution?`, `fps?`, `sizes?`, `stems?` | Output size and frame rate; `sizes` overrides a format (`{landscape: {width, height}}`, short side 720 to 1080); `stems` adds `stem-*.wav` per kind of sound |
| `speedRamp` | `sceneId`, `from?`, `to`, `steps?` | Continuous ramp (`layer.ramp`) over a one-clip scene without narration, pitch kept; with `steps`, constant-speed scenes instead |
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
| Position, size, crop | `setTransform` with `box`, `crop`; add `format` for one shape |
| Scale and rotation | `setTransform` with `scale` (0.1 to 4), `rotation` (-360 to 360 degrees), around the centre of the box. A scaled or rotated layer may cross safe edges or captions |
| Volume and mute | Clip layer: `volume` (0 to 2), `muted`. Narration line: the same. Music or effect: `gainDb` (-60 to 12), `muted` |
| Sound fades | `fadeIn`, `fadeOut` in seconds, on a clip layer (0 to 30) or a music or effect item |
| Picture animation | `setAnimation` |
| Caption text | Captions come from narration lines (`updateNarration`) and transcripts (`updateTranscriptSegment`) |
| Caption look and on/off | `setCaptionStyle`; one setting for all captions |

These fields type-check, the composition compiles and their calculations are unit tested. **No video has been rendered or previewed with them.**

### Operation shapes

Merging operations (`setTextStyle`, `setCaptionStyle`, `setAnimation`, `setTransition`) change only the keys given; a `null` value removes a key. `updateBrief` and `updateLayer` replace whole nested objects instead.

```json
{"op": "setTextStyle", "sceneId": "s1", "layerId": "t1", "style": {"family": "serif", "weight": 700, "size": 96, "color": "#ffcc00", "align": "left"}}
{"op": "setTextStyle", "sceneId": "s1", "layerId": "t1", "style": null}
{"op": "setCaptionStyle", "changes": {"enabled": true, "size": 1.2, "family": "sans", "weight": 800, "color": "text", "align": "center", "position": "bottom", "background": "none", "uppercase": true}}
{"op": "setTransform", "sceneId": "s1", "layerId": "l1", "box": {"x": 0.1, "y": 0.1, "w": 0.5, "h": 0.3}, "scale": 1.2, "rotation": -5}
{"op": "setTransform", "sceneId": "s1", "layerId": "l1", "format": "vertical", "box": {"x": 0, "y": 0.4, "w": 1, "h": 0.3}, "crop": null}
{"op": "setAnimation", "sceneId": "s1", "layerId": "l1", "enter": {"type": "rise", "seconds": 0.8, "easing": "spring"}, "exit": null}
{"op": "setZoom", "sceneId": "s1", "layerId": "l1", "keys": [{"t": 0, "scale": 1}, {"t": 3, "scale": 1.3, "x": 0.5, "y": 0.4}]}
{"op": "freezeFrame", "sceneId": "s1", "layerId": "v1", "at": 2.5}
{"op": "setTransition", "sceneId": "s2", "type": "crossfade", "seconds": 0.5, "audio": true}
{"op": "setExport", "resolution": "1440p", "fps": 60}
```

| Value | Rules |
| --- | --- |
| `style` | Layer types `text`, `title`, `kinetic`, `callout`, `lowerThird`, `cta`, `endCard`, `diagram`. No other keys |
| `family` | A font id from capabilities |
| `weight` | 300, 400, 500, 600, 700, 800 or 900 |
| `style.size` | 12 to 300 pixels on the drawing canvas (short side 1080). Unset: fitted to the box. A set size is not fitted and can overflow |
| `color`, `captions.background` | `primary`, `secondary`, `background`, `text` (brand colours), hex, or `rgb()`/`hsl()`. Background also `none` |
| `align` | `left`, `center`, `right` |
| `captions.size` | Multiplier, 0.5 to 2 |
| `captions.position` | `bottom`, `middle`, `top`. Key graphics keep clear of the strip at top or bottom, not in the middle |
| `setTransform` | With `format`: `box`, `crop`, `focus`, `scale`, `rotation` only. `focus` is `{x, y}` from 0 to 1 in the source. `fit` is `cover` or `contain` |
| `setZoom` | Up to 100 keys; `t` seconds from the layer's start, `scale` 0.1 to 8 (drawn as at least 1), `x`, `y` 0 to 1. `[]` or `null` removes |
| `setAnimation` | `type` from `animations`, `easing` from `easings`, `seconds` 0.05 to 30. A new animation needs `type` |
| `setTransition` | `type` from `transitions`, `seconds` 0 to 3 (default 0.4), `audio` (crossfade only, default true) |
| `freezeFrame` | Video layers. `at` must be while the layer is shown; it is stored as `freezeAt` in source seconds. A frozen clip is silent |
| `setExport` | `resolution`: `720p`, `1080p` (default), `1440p`, `2160p`, stored in `brief.export`. `fps`: 24, 25, 30, 60, stored in `timeline.fps` |

**Crossfade.** No time moves: scene starts, total length, captions, narration and ducking are unchanged. For `seconds` after the cut, the previous scene is held on its last frame under the incoming one. Its clip sound plays on with the source that follows the cut (silence if there is none) while the incoming clip sound rises. On the first scene it behaves as `fade`. Narration, music and effects are not crossfaded; overlap two music items with `fadeOut` and `fadeIn` for that.

## Capabilities for editors

`GET /capabilities` returns, inside `engine`, besides `formats`, `transitions`, `animations`, `operations` and the rest:

```json
{"easings": ["linear", "easeIn", "easeOut", "easeInOut", "spring"],
 "fonts": [{"id": "serif", "label": "Georgia", "stack": "Georgia, …, serif", "source": "system"}],
 "textStyle": {"layerTypes": [], "weights": [], "aligns": [], "size": {"min": 12, "max": 300}, "paletteColours": []},
 "captionStyle": {"positions": ["bottom", "middle", "top"], "scale": {"min": 0.5, "max": 2}},
 "export": {"resolutions": [{"id": "720p", "label": "720p", "sizes": {"vertical": {"width": 720, "height": 1280}}}], "frameRates": [24, 25, 30, 60]},
 "crossfade": {"movesTimeline": false, "maxSeconds": 3}}
```

No font files are shipped or downloaded. Each font is a stack of system families, so a machine without the first one shows the next.

The resolution applies to `final` renders. A `preview` render is always 0.6 of the 1080p size.

## Waveforms

`GET /projects/:p/assets/:assetId/waveform?buckets=800` returns `{assetId, seconds, buckets, peaks}`. `peaks[i]` (0 to 1) is the loudest sample from `i * seconds / buckets` of the source file, so a trimmed clip shows the slice from its `in` for `duration * speed`. `buckets` is 16 to 4000 (default 800); fewer come back for a very short file. Audio assets and video assets with sound only (400 otherwise). The first request runs FFmpeg and is cached in the project; 429 `BUSY` means two others are running. Tested with a stand-in for FFmpeg; **it has not been run on real media.**

## Layer boxes for direct manipulation

`GET /projects/:p/layout?format=vertical&time=7.5` (seconds on the edited timeline) returns

```json
{"revision": 4, "format": "vertical", "output": {"width": 1080, "height": 1920, "fps": 30, "resolution": "1080p"},
 "sceneId": "s2", "sceneTime": 1.5, "canvas": {"width": 1080, "height": 1920},
 "layers": [{"layerId": "t1", "type": "title", "index": 1,
   "box": {"x": 0.07, "y": 0.12, "w": 0.8, "h": 0.26}, "rect": {"x": 75.6, "y": 230.4, "w": 864, "h": 499.2},
   "content": {}, "bounds": {}, "transform": {"centreX": 507.6, "centreY": 480, "width": 864, "height": 499.2, "scale": 1, "rotation": 0},
   "opacity": 1, "crop": {}, "focus": {}, "keptSafe": true, "moved": false}]}
```

`box` is in fractions, every other rectangle in canvas pixels. Draw handles from `transform`; `bounds` is its upright outline; `content` is the visible picture inside `rect` before scale and rotation. Layers are in drawing order, last on top. `keptSafe` layers are held inside the safe edges and clear of captions, and `moved` says that happened: the drawn box then differs from the stored one. To move a layer, send `setTransform` with a new `box` (add `format` if only this shape should change). Scene transitions and camera zoom are not included.

For checking a layout without rendering, the answer also carries `caption` (`{text, lines, box}` at that moment, or null; widths come from the bundled or project fonts' metrics, so where the picture uses a system font a line may differ), and per layer `outsideSafe` and `coversCaption` (a key graphic at rest that scale or rotation pushed past the safe edges or over the caption) and, for title, text, kinetic and callout layers, `textOverflow` (the text does not fit its box). `problems` and `everywhere` list collisions and covered subjects, and `missingFonts` scripts no font draws; see [VISUAL_COMPOSITION.md](VISUAL_COMPOSITION.md), which also covers `POST /projects/:p/compose` (per-shape arrangement), `/subjects` (local subject detection) and `/framing`.

A UI that runs the same code can call `layerFrames(doc, {format, time, size})` from `drishyaforge/timeline/boxes.ts` without the request.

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
| `isCostAdmin(user)` | optional; only `true` shows that user provider costs. Without it nobody sees them |
| `isQuarantineAdmin(user)` | optional; only `true` lets that user see and purge the refused files of their own tenant. Without it nobody can |
| `audit(event)` | optional; receives every quarantine attempt (`action`, `outcome`, `tenant`, `subject`, `projectId`, `entry`). Default: one JSON line on stderr |
| `credits` | optional; `{consumption(tenantId), quote(tenantId, {kind, provider, estimatedUsd})}`, see below |

Storage quotas apply to every hosted engine: 10 GiB a project and 50 GiB a tenant unless the environment or the engine's own `limits` say otherwise (see [MCP.md](MCP.md#render-and-storage-limits)). A write that does not fit answers 402 `QUOTA_EXCEEDED`.

Quarantine: `GET /projects/:p/quarantine`, `GET /projects/:p/quarantine/:entry` (the record, size and hash, never the file) and `POST /projects/:p/quarantine/purge` `{entry?, confirm: true}` (all entries without `entry`). In local mode they are the owner's. There is no release route: upload the file again, or the owner runs `df quarantine <project> --release` on the server.

Every upload in hosted mode must be cleared by a scanner (`deps.scan` or ClamAV). An engine from `engineFor` without `requireScanning` is refused.

**Provider costs and credits.** USD amounts and provider usage are removed on the server from every answer, error and downloaded JSON report unless `isCostAdmin` says otherwise; a tenant's `admin` role does not count. The engine holds no prices for credits: the application's ledger supplies them. `credits.consumption(tenantId)` answers `{used, remaining?, limit?, unit?, entries?: [{at, kind, credits, projectId?}]}` for `GET /credits`; other fields are dropped. `credits.quote` turns an estimate into credits. A user who cannot see costs accepts `maxCredits` on `generate` and `transcribe` (`maxMediaCredits` on jobs) instead of `maxUsd`, which is refused; without a quote a charged request is not run.

**Extension routes.** `extension({req, res, url, user, csrf, canWrite, engine})` answers paths under `/api/x/`, after the host, sign-in, CSRF and write-role checks. It returns a JSON value, returns `undefined` for 404, or writes `res` itself. Anything needing more than "may edit projects" it must check itself. In hosted mode, unless the caller is a cost administrator, `res` is a stand-in that filters what is written: JSON loses provider costs and usage, amounts are removed from text, pictures, sound, video and fonts pass through, and any other content type is withheld with a 500. Webhook answers are filtered the same way for every caller.

The engine provides no accounts, storage service or security review of a deployment. Those are the embedding application's job.

## Hooks for an embedding application

- `webhook(context)` answers `/api/hooks/...` with no sign-in, session or CSRF check. It must verify every request itself and limit the body it reads.
- `hosted.recordDownload(user, {projectId, jobId, name, bytes, range})` is called before a render file is sent.
- `RATE_LIMITED` answers 429 and `NOT_ENTITLED` answers 403, including a rate limit raised during sign-in.

Derived media: clean-up needs a filter the bundled FFmpeg lacks except loudness; pass `deps.ffmpeg` and `deps.filters` to `createEngine` to use your own. Tested with a stand-in for FFmpeg only.

## JavaScript client

`drishyaforge/client` ([api/client.mjs](../api/client.mjs)) has one method per route and no dependencies. Path values come first, then the body or the query. It fetches the session cookie and CSRF token itself; hosted sign-in headers go in `headers`. A server error is thrown as `ApiError` with `status`, `code` and `details`.

```js
import {createClient} from 'drishyaforge/client';

const df = createClient({baseUrl: 'http://127.0.0.1:4317'});
const project = await df.createProject({name: 'Launch teaser'});
const captions = await (await df.exportFile(project.id, 'captions.srt')).text().catch(() => '');
```

`approve`, `approveStoryboard` and `confirmAssetRights` record a person's decision. Do not call them on your own.
