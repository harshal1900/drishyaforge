# Commands per step

`df` means `node "$DRISHYAFORGE_HOME/engine/cli.mjs"`.

| Step | MCP tool | CLI |
| --- | --- | --- |
| Discover | `capabilities`, `template_list` | `df capabilities` |
| Create or open | `project_create`, `project_list`, `project_get`, `project_duplicate` | `df create "<name>" brief.json`, `df list`, `df get <p>` |
| Import | `asset_import`, `asset_rights_check`, `asset_search` | `df import <p> <file> rights.json` |
| Plan | `plan_request` | `df plan <p> "<request>"` |
| Change | `edit_propose`, `edit_apply` | `df propose <p> ops.json`, `df apply <p> ops.json <revision>` |
| Render | `render_start`, `job_status`, `job_list`, `job_cancel` | `df render <p> preview <format>`, `df jobs <p>`, `df job <p> <job>`, `df cancel <p> <job>` |
| Export | `export_list` | files in `<workspace>/projects/<p>/exports/<job>/` |
| History | `revision_list`, `revision_restore` | `df revisions <p>`, `df restore <p> <revision>` |

## Approval

The person runs this themselves in a terminal, or uses an application built on the REST API:

Their terminal needs the same `DRISHYAFORGE_WORKSPACE` as yours, so give them the line with its real values:

```bash
DRISHYAFORGE_WORKSPACE=/path/to/video-workspace node "$DRISHYAFORGE_HOME/engine/cli.mjs" approve <project> preview "Their Name"
```

It is bound to the content of that revision and to the shapes previewed, at its size and frame rate. Any edit leaves it behind, so a final render then needs a new preview and approval.

## Editing supplied footage

Import the recording, add a transcript with `setTranscript` (source times), and place it as a video layer. Keep the person's own voice (`brief.narration.mode` `original`) unless they ask otherwise. Remove mistakes or silences with `cutSourceRanges`, then tell them what was cut so they can check it. Source files are never changed.

With the person's local recogniser set up, `transcribe_local` proposes the transcript and `cuts_propose` the cuts (give `options.fillerWords` for languages other than English). A presentation file is read with `slides_read`; `capture_run` captures pages on this computer only when the person has turned it on, and clicks are real, so list only safe steps. If a tool is refused as unavailable, tell the person what it names.
