# Publishing add-on (development, mock only)

A review-and-approve step between a finished episode and publication. **It cannot publish anything yet**: YouTube is simulated, email is written to a local folder, and LinkedIn is a checklist you carry out yourself. It has no third-party packages and the video engine does not depend on it.

## Try it

```bash
npm --prefix publishing run demo
```

That runs a simulated publication of the solar system example from start to finish. Add `-- --serve` to open the review page yourself (the address and a demo passphrase are printed).

## Use it on your own episode

```bash
node publishing/cli.mjs submit episodes/my-episode
node publishing/cli.mjs set-passphrase
node publishing/cli.mjs serve
```

`submit` writes `publish/publish.json` from the episode's videos, thumbnails, sources and `publish/*.md`. On the review page you watch both formats, edit the text, answer the disclosure questions and approve, request changes or reject. Run `node publishing/cli.mjs` to list all commands.

## Rules it enforces

- Approval is tied to the exact text, settings and file contents. Any change cancels it.
- Unused approvals expire after 72 hours; notification links after 48.
- Opening a link or page changes nothing. No command approves.
- Manual steps can be ticked off while paused, because ticking only records what you did.
- Each platform gets one job. After a lost reply nothing is re-sent until you have looked, and confirming a lost upload needs the video's id.
- The same video file is not sent twice to a platform, even under another episode name.
- Approval that runs out part way stops the remaining steps. Approving the unchanged version again continues where it stopped.
- A schedule time that has already passed is never sent, because it would publish at once.
- While a schedule is live on a platform, the text cannot be edited. Cancel first. If removing a schedule fails, the episode says so.
- "Pause all publishing" stops further sending. It cannot hold a video a platform has already scheduled; cancel that episode to remove the schedule.

## Limits

- The review page is reachable only from the computer running it. Phone approval needs a later cloud deployment.
- The protection is against mistakes, other websites and strangers. A program running under your own user account, including a coding agent with file access, could edit the local database.
- The audit log shows edited or removed entries, not entries cut off the end.
- Data is kept in `~/.drishyaforge/publishing` (change with `DRISHYAFORGE_PUBLISH_HOME`). Copies of submitted videos are not yet deleted automatically.
- There is no working YouTube, LinkedIn, Gmail or WhatsApp connection, and no cloud code. An off-by-default first private YouTube upload, never yet run against Google, is described in [LIVE.md](LIVE.md). LinkedIn posting stays manual because its API terms restrict automated posting.

## Adding a platform

An adapter provides `steps()`, `run(step, context)`, `unschedule()`, and says which steps are safe to resume. See `src/adapters/mock.mjs` and `errors.mjs`. A new platform also needs its entry in `src/manifest.mjs` and the review page.
