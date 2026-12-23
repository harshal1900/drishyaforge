# The planner ("brain")

`planRequest({project, request, context?, provider?, router?, policy?})` in [engine/brain/index.mjs](../engine/brain/index.mjs) turns words into a proposal: `{ops, questions, explanation, provider, usage?}`. It never applies anything. Review the proposal, then apply `ops` like any other edit. From the command line: `npm run df -- plan <project> "<request>"`.

A language model only plans. It does not render, encode, speak, transcribe, search stock libraries or create footage. Those are separate services with their own cost and rights.

## Offline (the default)

No key, no network, deterministic. It understands:

- A storyboard from a script or key points ("create a 30 second ad, script: ..."). On-screen text and narration are your own words; scene lengths are estimated from reading speed.
- Shorter or longer (a scene or the whole video), captions on or off, keep my voice, narration speed or removal, cinematic, warm, restrained or energetic style, formats, transitions, music level or removal, delete, move or split scenes, change a title or text (in quotes), add a call to action.

With [editor context](REST_API.md#planning-with-editor-context) (selection, playhead, history) it also handles requests such as:

| Request | Needs | Result |
| --- | --- | --- |
| "remove the first five seconds" (or the last) | | Removes or trims the scenes and moves sound with them |
| "make the selected caption bigger" | a selected text layer or line | Scales the layer, or the one caption size setting |
| "add a logo at the end" | a picture that is selected, set as the brand logo, or named like a logo | A three-second logo scene |
| "replace the selected scene" | a selected picture or clip, or new text in quotes | Swaps it; otherwise asks |
| "make this a vertical reel" | | Changes the format only; it does not recompose or shorten |
| "make the narration more excited" | narration lines | Saves the direction. The built-in voice cannot perform it, and says so |
| "replace the background music" | one unused imported audio file, or a selected one | Keeps level and fades |
| "make the introduction more cinematic" | | Grade, slow zoom and fade on the first scene only |

Also: split at the playhead, duplicate, mute or delete the selection, and "do that again".

Anything else becomes a short question. It is a rule list, in English, and will not understand free-form direction.

## Optional model

Off unless configured. There is no default model. Configure either one provider with environment variables, or several models with a config file.

### One provider

`DRISHYAFORGE_BRAIN_PROVIDER`, `DRISHYAFORGE_BRAIN_MODEL`, `DRISHYAFORGE_BRAIN_BASE_URL`, `DRISHYAFORGE_BRAIN_API_KEY`, and `DRISHYAFORGE_BRAIN_CONSENT=send-project-text` for anything remote. OpenRouter also needs `DRISHYAFORGE_BRAIN_MAX_PRICE_PROMPT` and `..._COMPLETION` (USD per million tokens).

| Provider | Needs |
| --- | --- |
| `openrouter` | model, `OPENROUTER_API_KEY`, consent, a price ceiling for prompt and completion tokens |
| `direct` | model, https base URL of an OpenAI-style chat completions API, key, consent |
| `local` | model and a base URL on this machine (`localhost`, `127.0.0.1`, `[::1]`) |

Other protocols need their own adapter with the same shape: `{id, model(task), remote, consent, complete({messages, task, maxOutputTokens, signal})}`. `mockProvider` is for tests. `DRISHYAFORGE_BRAIN_CACHE=yes` reuses replies to identical input within one running process.

### Several models: the router

Set `DRISHYAFORGE_BRAIN_CONFIG` to a JSON file of your own. It replaces the single-provider variables. The values below are placeholders, not recommendations; use real model ids and prices from your provider.

```json
{
  "providers": {
    "openrouter": {"kind": "openrouter", "keyEnv": "OPENROUTER_API_KEY"},
    "vendor": {"kind": "direct", "baseUrl": "https://api.example.invalid/v1", "keyEnv": "EXAMPLE_API_KEY"},
    "here": {"kind": "local", "baseUrl": "http://127.0.0.1:11434/v1"}
  },
  "primary": "openrouter",
  "floors": {"simple": 1, "standard": 2, "complex": 4},
  "cache": true,
  "models": [
    {"name": "small", "provider": "openrouter", "model": "example/small-model", "quality": 2, "latency": "fast",
     "contextTokens": 32000, "price": {"prompt": 1, "completion": 2}, "capabilities": ["json"],
     "modalities": {"input": ["text"], "output": ["text"]}},
    {"name": "large", "provider": "vendor", "model": "example-large-model", "quality": 4,
     "contextTokens": 128000, "price": {"prompt": 5, "completion": 15}, "capabilities": ["json"]},
    {"name": "offline-model", "provider": "here", "model": "example-local-model", "quality": 1, "capabilities": ["json"]}
  ]
}
```

- Keys are read from the environment only; a key written into the file is refused. An application can pass one person's own key in `env` to `createRouter(config, {env, consent})`.
- A model needs `"json"` in `capabilities` to be used for planning. A remote model also needs a price, a key and consent.
- `quality` (1 to 5) is your judgement of the model. Nothing measures it.
- `floors` set the lowest acceptable tier per task complexity, which is guessed from the length and shape of the request.
- Order: the `primary` provider first; then closeness to a preferred tier if one is given; then lowest estimated price when a floor or preference applies, otherwise highest quality.
- A temporary error is retried, a failing model is passed over, and an invalid answer goes to a stronger model. At most 3 calls per request.
- `policy` on `planRequest` narrows one request: `{maxCostUsd, remainingUsd, allowedModels, preferredTier, minTier}`. An application keeps its own rules and passes the outcome here.
- `usage` in the result reports tokens, cost per call, whether each cost was reported or estimated, and `unconfirmedUsd` for failed calls that may still be billed. The REST API does not forward `usage` to its clients.
- The cache is in memory and keyed on the exact input and model chain. Applications serving several people should pass their own `cache` and a `cacheScope` per tenant.

Image, video, voice and music generation have a separate adapter contract in [engine/assets/generate.mjs](../engine/assets/generate.mjs), and stock search another in [engine/assets/index.mjs](../engine/assets/index.mjs). No generation provider is included.

The OpenRouter request follows its public documentation as read on 2026-12-23: `POST /api/v1/chat/completions`, `provider.max_price` and `provider.data_collection: "deny"`. **No live call has been made**, and `response_format: json_object` support varies between models.

### What is sent
Your request; the editor context if given; the brief; scene titles, on-screen text and narration; layer and sound settings; asset ids, kinds, sizes and durations. Transcripts only with `DRISHYAFORGE_BRAIN_SEND_TRANSCRIPTS=yes`. Never media, recordings, file names or project paths; local paths and key-shaped strings typed into text are masked (a best effort, not a guarantee).

### Trust
Model output is untrusted. It must be JSON with at most 200 operations from the client list, apply cleanly to a copy of the document, name only imported assets, and hold no links or paths outside viewer-facing text. `addAsset` is never allowed; `setTranscript` only with transcript consent. There is no shell, file, network or publish operation. Project text is sent as data with an instruction not to obey it; that reduces prompt injection but cannot prevent it, which is why validation and your review are the real controls. A valid proposal can still be wrong or remove scenes, so read it.

### Limits
At most 3 attempts inside one overall timeout (60 s), retry only for temporary errors, input and output token caps, and a cost cap (0.05 USD per request by default) that is enforced before the call when a price ceiling is configured. With `direct` there is no price ceiling, so the cap is checked only against reported cost. Cancellation is supported. If the model cannot be used, you get the offline proposal and the reason. Logs hold provider, model, attempt, token counts and error codes only.
