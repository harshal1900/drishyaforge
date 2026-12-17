# Live YouTube: first private upload (activation code, never run against Google)

Off by default. It has only run against stand-ins, so treat every request format as unproven.

## What it can do
Sign in with the single permission `youtube.upload`, upload **one private video and its thumbnail**, and revoke the sign-in. The network layer refuses anything else: public or scheduled videos, comments, captions, edits and deletions. Gmail has an adapter but no activation.

## Safeguards
- Two switches: `DRISHYAFORGE_PUBLISH_MODE=live` and `{"youtube": true}` in `live.json`.
- Separate data folder (`~/.drishyaforge/publishing/live`): mock approvals never count.
- Approval on the live review page, then a typed confirmation in a terminal. The review page cannot upload.
- Approval, pause and switches are checked before every request.
- The sign-in token is kept in the macOS Keychain and passed on standard input. Programs running as your user may still be able to read it. Other systems are not supported.

## Setup, when approved
1. In Google Cloud (no billing account): create a project and enable **YouTube Data API v3**.
2. Set up the consent screen as External, status **Testing**, with your account as a test user and the `youtube.upload` scope. In Testing, the sign-in expires after **7 days**.
3. Create an OAuth client of type **Desktop app**, download its JSON and save it as `~/.drishyaforge/publishing/live/google-client.json`.
4. Create `~/.drishyaforge/publishing/live/live.json` containing `{"youtube": true}`.

Console menu names are not quoted here because they were not checked.

## Commands (run yourself, from the repository folder)
```bash
export DRISHYAFORGE_PUBLISH_MODE=live
node publishing/live.mjs dry-run examples/solar-system     # works with no setup
node publishing/live.mjs set-passphrase
node publishing/live.mjs submit examples/solar-system
node publishing/live.mjs serve                             # approve: YouTube only, private, no schedule
node publishing/live.mjs connect                           # in a second terminal
node publishing/live.mjs upload solar-system
node publishing/live.mjs disconnect                        # when finished
```

If a run is interrupted, run `upload` again after a minute (after 15 minutes if the program was killed). It asks YouTube what it already has. `outcome unknown` means: check YouTube Studio, then answer on the review page. Delete the test video yourself in YouTube Studio.

## Unconfirmed until a real upload
- That Google accepts these requests, including `uploadType=media` on `thumbnails.set`.
- Whether the channel may set custom thumbnails (needs a verified channel).
- That the video stays private and `notifySubscribers=false` is honoured.
- Error reasons for quota and upload limits, and any limit on unaudited projects.
- Captions, comments, scheduling (`videos.update`) and Gmail are not part of activation.

## Sources (read 2026-12-17)
- https://developers.google.com/identity/protocols/oauth2 and /oauth2/native-app
- https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
- https://developers.google.com/youtube/v3/docs/videos/insert and /thumbnails/set
