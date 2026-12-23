# The planner ("brain")

`planRequest({project, request, provider?})` in [engine/brain/index.mjs](../engine/brain/index.mjs) turns words into a proposal: `{ops, questions, explanation, provider}`. It never applies anything. Review the proposal, then apply `ops` like any other edit. From the command line: `npm run df -- plan <project> "<request>"`.

A language model only plans. It does not render, encode, speak, transcribe, search stock libraries or create footage. Those are separate services with their own cost and rights.

## Offline (the default)

No key, no network, deterministic. It understands:

- A storyboard from a script or key points ("create a 30 second ad, script: ..."). On-screen text and narration are your own words; scene lengths are estimated from reading speed.
- Shorter or longer (a scene or the whole video), captions on or off, keep my voice, narration speed or removal, cinematic, warm, restrained or energetic style, formats, transitions, music level or removal, delete, move or split scenes, change a title or text (in quotes), add a call to action.

Anything else becomes a short question. It is a rule list, in English, and will not understand free-form direction.

## Optional model

Off unless configured (see [deploy/env.example](../deploy/env.example)). There is no default model.

| Provider | Needs |
| --- | --- |
| `openrouter` | model, `OPENROUTER_API_KEY`, consent, a price ceiling for prompt and completion tokens |
| `direct` | model, https base URL of an OpenAI-style chat completions API, key, consent |
| `local` | model and a base URL on this machine (`localhost`, `127.0.0.1`, `[::1]`) |

Other protocols need their own adapter with the same shape: `{id, model(task), remote, consent, complete({messages, task, maxOutputTokens, signal})}`. `mockProvider` is for tests.

The OpenRouter request follows its public documentation as read on 2026-12-23: `POST /api/v1/chat/completions`, `provider.max_price` and `provider.data_collection: "deny"`. **No live call has been made**, and `response_format: json_object` support varies between models.

### What is sent
Your request; the brief; scene titles, on-screen text and narration; asset ids, kinds, sizes and durations. Transcripts only with `DRISHYAFORGE_BRAIN_SEND_TRANSCRIPTS=yes`. Never media, recordings, file names or project paths; local paths and key-shaped strings typed into text are masked (a best effort, not a guarantee).

### Trust
Model output is untrusted. It must be JSON with at most 200 operations from the client list, apply cleanly to a copy of the document, name only imported assets, and hold no links or paths outside viewer-facing text. `addAsset` is never allowed; `setTranscript` only with transcript consent. There is no shell, file, network or publish operation. Project text is sent as data with an instruction not to obey it; that reduces prompt injection but cannot prevent it, which is why validation and your review are the real controls. A valid proposal can still be wrong or remove scenes, so read it.

### Limits
At most 3 attempts inside one overall timeout (60 s), retry only for temporary errors, input and output token caps, and a cost cap (0.05 USD per request by default) that is enforced before the call when a price ceiling is configured. With `direct` there is no price ceiling, so the cap is checked only against reported cost. Cancellation is supported. If the model cannot be used, you get the offline proposal and the reason. Logs hold provider, model, attempt, token counts and error codes only.
