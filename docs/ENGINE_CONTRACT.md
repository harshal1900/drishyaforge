# Shared engine contract (draft)

This covers episode render jobs and providers. Projects, editing and the newer clients are described in [ARCHITECTURE.md](ARCHITECTURE.md).

Status: **proposal for integration review**. Only the file formats and npm commands marked *today* exist. Implemented so far: the render job record (section 3), `status`/`artifacts`/`list` reads, credential redaction, and the local provider interface with a synthetic fixture (section 4). No MCP server, UI or model adapter is built, and `schemaVersion` is not yet enforced.

One engine, many callers. The command line, a coding agent, a future MCP server and a future UI all call the same operations with the same JSON, so a result never depends on which client asked.

## 1. Versioned project input

Input is plain files (*today*): `project.json`, `episode.json`, `sources.json`, `assets/` (+ `assets/provenance.json` for supplied media).

- Add `"schemaVersion": 1` to `project.json` and `episode.json`. Missing means 1.
- Same major version: only additive changes, unknown optional fields ignored with a warning. A higher major is refused with a message naming the version that is needed.
- Resolution (profile, cast, defaults) is deterministic and writes `resolved/` (*today*). A job records the SHA-256 of every input it read.

## 2. Operations

| Operation | Input | Result | Today |
| --- | --- | --- | --- |
| `validate` | episode folder | `{problems[], estimate}` | `npm run validate` |
| `plan` (optional) | episode folder, formats | scene list, expected frames, assets needed | `npm run preview` (contact sheet) |
| `render` | episode folder, formats, options | a job (below) | `npm run video`; core: `renderEpisode()` in `scripts/lib/render.mjs` |
| `status` | job id | the job record | `npm run jobs -- <id>`; core: `readJob()` in `scripts/lib/jobs.mjs` |
| list | optional episode | job summaries, newest first | `npm run jobs`; core: `listJobs()` |
| `artifacts` | job id | list of artifacts | `artifacts()`; also in the job record |
| `cancel` | job id | job record, state `cancelled` | only Ctrl-C / stop of the running command; no remote cancel yet |

Errors are `{code, message, path?}`; `problems[]` from validation use the same shape. Operations are idempotent for identical inputs (narration is already reused when unchanged).

## 3. Render job

File `workspace/jobs/<job-id>/job.json` (*today*), written atomically, the single source of truth every client reads. Added by readers: `stale: true` when the process that owned an unfinished job has gone. A record from a newer schema is refused with a clear message. If the jobs folder cannot be written the render warns once and carries on, so existing workflows are unaffected. Progress is coarse (format and step: prepare, render, subtitles, check), not frames. `inputs` lists only files that exist.

```json
{"schemaVersion": 1, "id": "…", "episode": "my-id", "take": "v1", "formats": ["landscape"],
 "engine": {"version": "0.1.0-alpha", "remotion": "4.0.550"},
 "inputs": {"project.json": "sha256:…", "episode.json": "sha256:…"},
 "state": "queued | preparing | rendering | checking | done | failed | cancelled",
 "progress": {"scene": "intro", "frame": 120, "frames": 900},
 "problems": [], "startedAt": "…", "endedAt": "…",
 "artifacts": [{"kind": "video | subtitles | metadata | thumbnail | timing", "format": "landscape", "path": "outputs/my-id/….mp4", "sha256": "sha256:…", "bytes": 0}]}
```

Artifacts stay local and unpublished. Publishing is outside the engine and always needs a person.

## 4. Providers (bring your own model)

Off by default; a project renders with none. **Implemented (local only):** `scripts/lib/providers.mjs`. Remote and paid providers, credential loading and a project-level `providers` setting are not built.

A provider is a module object:

```
{kind: "image" | "video", id, capabilities?, run(request) -> {files: [{path, mediaType?, width?, height?}], provenance: {title, author, source, license, origin}}}
```

**Registering an adapter** (from code, before use): `registerProvider(provider)`. It must have a unique `id` of letters, digits, `-`, `_`; a known `kind`; a `run` function; and no `paid` or `remote` flag (those are refused with `PROVIDER_NOT_LOCAL` for now). `runProvider(id, {name, prompt?, settings?}, {episodeDir, episode, destination?})` is the single call every client uses.

What the engine does around `run`:

- The request holds a `name`, a prompt and settings only. Any key that looks like a credential (key, token, secret, password, credential, authorization), at any depth, is refused (`CREDENTIAL_IN_REQUEST`).
- The provider receives a private staging folder, never the real `assets/`, so it cannot overwrite an existing asset. Each listed file must be a regular file inside that folder (no `..`, absolute paths or links), 1 byte to 64 MiB, of an allowed type (png, jpg, webp, mp4, webm), with known width and height (read from PNGs). Accepted files are moved into `assets/` (or a folder inside it given as `destination`); a name that already exists is refused (`OUTPUT_EXISTS`).
- `provenance` is required (`origin` is `generated` for model output) and is written to `assets/provenance.json` with the provider id, then the result goes through the same media checks as a supplied picture (`mediaProblems`). Any failure removes the new files and restores the previous record.
- An adapter's error is re-thrown as `PROVIDER_FAILED` with credential values hidden. Error codes are stable strings: `PROVIDER_UNKNOWN`, `REQUEST_INVALID`, `DESTINATION_OUTSIDE`, `OUTPUT_MISSING`, `OUTPUT_OUTSIDE`, `OUTPUT_TYPE`, `OUTPUT_TOO_LARGE`, `OUTPUT_INVALID`, `OUTPUT_EXISTS`, `PROVENANCE_MISSING`, `VALIDATION_FAILED`.

### The fixture provider

`fixture-image` (built in) makes a small deterministic gradient picture from the prompt, with no model, network or credentials.

- **It proves:** registration, request handling, path confinement, type and size checks, provenance recording and integration with the media checks.
- **It does not prove:** that any real model works, picture quality, speed, that a licence claim is true, or how credentials are handled. A real adapter needs its own tests with that provider.

Future adapters follow the same shape. A remote adapter will also need credential loading (next section), a cost declaration and consent before any paid call, and a design for timeouts and cancellation; none of that exists yet.

## 5. Credentials

Never in `project.json`, `episode.json`, job files, logs, metadata or video. They live in environment variables or the operating system's secure store. The ignored `drishyaforge.local.json` maps a provider id to a module and to the **names** of the variables it reads:

```json
{"providers": {"my-image": {"module": "./providers/my-image.mjs", "credentialEnv": ["MY_IMAGE_KEY"], "paid": true}}}
```

Logs and errors redact those values. Sharing a project folder therefore shares no access.

## 6. Clients

- **CLI / agent (today):** the npm commands above; same files, no extra state.
- **MCP (future):** one tool per operation; arguments and results are exactly the JSON above. A server only calls the engine and holds no logic of its own.
- **UI (future):** a local page over the same operations; progress comes from `job.json`; edits are written back to the project files.

## 7. Source media in shots

For Codex and any audio work: videos in `media` layers are rendered **muted**, always. Their sound is not in the soundtrack. Narration, music and effects are the only sound, and the mixer builds it from sound files. To use sound from a clip, extract it to a separate audio file, record its licence and add it as the music track (`"track": "file:assets/…"`); it then follows the music rules (ducking, fades, loudness). Layer-level source audio is not supported.

## Open questions for integration

1. Job storage under `workspace/jobs/` versus extending `outputs/<id>/`.
2. Whether `plan` is worth a separate operation or `validate` returns the plan.
3. Resumable and cancellable renders (needs the per-scene cache on the roadmap).
