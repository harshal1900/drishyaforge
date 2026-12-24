# Errors and resuming

| Code | Do this |
| --- | --- |
| `REVISION_CONFLICT` | Someone else changed the project. Read it again and redo the change on the new revision. Do not resend blindly |
| `VALIDATION_FAILED`, `OP_INVALID`, `OP_UNKNOWN` | Nothing was saved. Fix the operation named in the message |
| `BAD_REQUEST` | Fix the arguments |
| `APPROVAL_REQUIRED` | Ask the person to review and approve the preview, or the storyboard if the message says so. There is no other way |
| `CONTINUITY_ERROR` | Run `continuity_check`, fix the scenes or correct the bible with the person, then preview again |
| `NOT_FOUND` | List projects, jobs or revisions again |
| `NOT_AVAILABLE` | This installation lacks that part. Say so and use another route |
| `PATH_REFUSED` | Ask the user to put the file in an import folder. Do not move it yourself without asking |
| `BAD_SOURCE`, `BAD_MEDIA` | The file is unusable; say why |
| `NOTHING_TO_RENDER` | Add scenes first |
| `QUOTA_EXCEEDED` | Storage is full. The person removes old exports or projects; `df recover <project> --cache` frees what can be made again |

To resume after an interruption: `project_list`, then `project_get` and `job_list`. Renders keep running when the client goes away. A job with `stale: true` lost its worker: retry it, or start a new render. `df recover [project]` clears what killed renders and derivations left; it never touches sources or finished files. `--elsewhere` (leftovers of another machine or container) is the person's. Files refused at import are the person's to look at, delete or release (`df quarantine`); do not do it for them. To undo, restore an earlier revision; history is kept.
