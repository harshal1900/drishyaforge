# Live YouTube and Gmail adapters (not usable yet)

`src/live/` holds adapters for YouTube, Gmail and Google sign-in. They have **only run against fake transports**. The application does not load them, there is no network transport, and `createApp` still refuses any mode except mock.

## Switches
A live adapter refuses to start, and refuses each request, unless both are true:
1. `DRISHYAFORGE_PUBLISH_MODE=live`
2. `live.json` in the private data folder contains `{"youtube": true}` or `{"gmail": true}`

## What is missing before real use
| Missing | Why it was not built |
|---|---|
| A Google Cloud project, OAuth client and consent screen | Needs the owner's account and acceptance of Google's terms |
| Secure storage for the refresh token (for example macOS Keychain) | Cannot be checked without a real token |
| Loopback listener for the sign-in redirect | Same |
| A network transport that does not follow redirects (308 means "continue the upload") | Left out so no real request can happen |
| Wiring into `createApp`, and a live wording for the review page | Activation should be a reviewed change |

## Unconfirmed, to check with a private test video
- Upload type parameters for `thumbnails.set` (`uploadType=media`) and `captions.insert` (`uploadType=multipart`); the reference pages do not state them.
- That `videos.update` without `publishAt` removes a schedule. The adapter reads the video back and reports failure if it did not.
- Whether a comment can be posted on a private or just-published video. Pinning is not in the documented API, so it stays manual.
- The exact error reasons for quota and upload limits.
- Whether YouTube restricts uploads from unaudited projects to private for this project (the policy changed in 2026).
- Whether an OAuth app in personal or testing use must be re-authorised every 7 days.

Paid promotion is not sent through the API: such a video is refused and must be uploaded by hand.

## Sources (read 2026-12-17)
- https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
- https://developers.google.com/youtube/v3/docs/videos, /videos/insert, /videos/update, /thumbnails/set, /captions/insert, /commentThreads/insert, /errors
- https://developers.google.com/identity/protocols/oauth2/native-app
- https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send
