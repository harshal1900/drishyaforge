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

To resume after an interruption: `project_list`, then `project_get` and `job_list`. Renders keep running when the client goes away. A job with `stale: true` lost its worker: start a new render. To undo, restore an earlier revision; history is kept.
