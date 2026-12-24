# The planner ("brain")

`planRequest({project, request, context?, provider?, router?, policy?})` in [engine/brain/index.mjs](../engine/brain/index.mjs) turns words into a proposal: `{ops, questions, explanation, provider, usage?}`. It never applies anything. Review the proposal, then apply `ops` like any other edit. From the command line: `npm run df -- plan <project> "<request>"`, and `npm run df -- route <project> "<request>"` to see which model that would call and why, without calling it.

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

`DRISHYAFORGE_BRAIN_PROVIDER`, `DRISHYAFORGE_BRAIN_MODEL`, `DRISHYAFORGE_BRAIN_BASE_URL`, `DRISHYAFORGE_BRAIN_API_KEY`, and `DRISHYAFORGE_BRAIN_CONSENT=send-project-text` for anything remote. Remote providers also need `DRISHYAFORGE_BRAIN_MAX_PRICE_PROMPT` and `..._COMPLETION` (USD per million tokens). A remote model whose price is unknown is never called, because no budget could hold it.

| Provider | Needs |
| --- | --- |
| `openrouter` | model, `OPENROUTER_API_KEY`, consent, a price ceiling for prompt and completion tokens |
| `direct` | model, https base URL of an OpenAI-style chat completions API, key, consent, the price per million tokens (used for estimates; the provider does not enforce it) |
| `local` | model and a base URL on this machine (`localhost`, `127.0.0.1`, `[::1]`) |

Other protocols need their own adapter with the same shape: `{id, model(task), remote, consent, maxPrice, complete({messages, task, maxOutputTokens, signal})}`, returning `{text, usage, finishReason?, refusal?}` and marking an error `billed: false` only when nothing chargeable happened. `mockProvider` is for tests. `DRISHYAFORGE_BRAIN_CACHE=yes` reuses replies to identical input within one running process.

### Several models: the router

Set `DRISHYAFORGE_BRAIN_CONFIG` to a JSON file of your own; it replaces the single-provider variables. Start from [config/brain.example.json](../config/brain.example.json), whose ids and prices are placeholders, not recommendations.

- Keys are read from the environment only; a key written into the file is refused. An application can pass one person's own key in `env` to `createRouter(config, {env, consent})`.
- A model needs `"json"` in `capabilities` to be used for planning. A remote model also needs a price, a key and consent. `price` is `{prompt, completion}` in USD per million tokens, optionally with `request` and `image` in USD each.
- `quality` (1 to 5) is your judgement of the model. Nothing measures it, and a cheap model is not acceptable just because it is cheap: set `floors`.
- `floors` set the lowest acceptable tier per task complexity, which is guessed from the length and shape of the request.

### How a model is chosen

First, models that may not be used are removed: no key or consent, no price, not allowed by policy, a missing capability or input or output kind, context too short, below the quality floor, over budget, or a provider paused after failures. The budget and the floor are never traded for anything.

The rest are ordered by: the `primary` provider first; closeness to `preferredTier` if given; then a weighted score.

| Part | From |
| --- | --- |
| quality | the configured tier |
| cost | estimated price for this request divided by the observed success rate, ranked among the candidates |
| latency | observed time after 3 calls, otherwise the declared `latency` |
| reliability | share of this model's calls that gave a usable answer, smoothed (no record counts as 0.8) |
| fit | share of `policy.prefer` capabilities the model has |

`objective` (`economy`, `balanced` or `quality`, in the file or per request) sets the weights; `weights` overrides single ones. Without it, `economy` applies when a floor or preferred tier says what is good enough, otherwise `quality`. A model that failed more than half of 10 or more calls goes last.

### Retries and escalation

At most 3 calls per request (a caller can raise this, up to 6), inside one timeout.

| What happened | Next |
| --- | --- |
| Temporary error | retried, then another model |
| Other error | another model |
| Invalid answer | told why; a stronger model if there is one |
| Refused or cut off | a different model only, stronger if possible; otherwise stop |
| `confidence` below `minConfidence` (file or policy) | a stronger model; if that fails or cannot be paid for, the unsure answer is used |

Three provider failures in a row (server errors, timeouts, rate limits, rejected credentials) pause that provider for 60 s, doubling up to 15 minutes (`breaker` in the file changes this).

### Budgets and credit reservations

| Limit | Set by |
| --- | --- |
| Per request, default 0.05 USD | `DRISHYAFORGE_BRAIN_MAX_COST_USD`, `policy.maxCostUsd` (replaces it), `budget.perRequestUsd` in the file (a ceiling on both) |
| What the caller has left | `policy.remainingUsd` |
| Per day, and per project per day (UTC) | `DRISHYAFORGE_BRAIN_MAX_DAY_USD`, `..._MAX_PROJECT_DAY_USD`, `budget.perDayUsd`, `budget.perProjectDayUsd`; the lower applies |
| Every paid call for one project, or one render job | `DRISHYAFORGE_PROJECT_BUDGET_USD`, `DRISHYAFORGE_JOB_BUDGET_USD`; see [PROVIDERS](PROVIDERS.md) |

Frame and footage review obey the same caps: the per-request cost (the accepted `maxUsd` does not raise it), the input and output token caps, both daily limits, the file's `budget` and the reservation requirement.

A limit of 0 allows only free local models, and a value that cannot be read counts as 0. Before each call, its worst case (estimated input, the full output cap, per-request and per-image fees) is held against every limit; afterwards the actual cost replaces it. A call that failed or was abandoned stays counted at its worst unless the endpoint clearly rejected it (HTTP 400, 401, 402, 403, 404, 413, 422, 429). Holds are written to `brain/state.json` in the [workspace](WORKSPACE.md) (or `DRISHYAFORGE_BRAIN_STATE`) under a lock, so several processes cannot spend the same money twice. A damaged state file stops model calls; it is not reset.

These limits rest on the prices you declare. OpenRouter enforces them (`max_price`); a direct API does not, and token counts are estimates.

An application that sells credits passes `reserve` to `planRequest` or `createRouter`:

```js
reserve: async ({amountUsd, provider, model, task, attempt, key}) => ({commit: async (actualUsd) => {}, release: async () => {}})
```

It runs before every remote call, retries and escalations included. Throwing refuses the call (`BRAIN_CREDITS`). `commit` receives the actual or worst-case charge; `release` means nothing was charged. If `commit` fails, the application's hold must stay in place. `requireReservation: true` or `DRISHYAFORGE_BRAIN_REQUIRE_RESERVATION=yes` forbids remote calls when no hook is given. Margins and credit prices are the application's own rules; the engine knows only USD costs. The bundled REST API and MCP tools pass no hook, so with that requirement set they plan offline or locally.

`limitsFromEnv`, `budgetFromEnv` and `DEFAULT_MAX_COST_USD` are exported from `drishyaforge/brain`, so an application need not parse these variables itself.

### Using it

- `policy` on `planRequest` narrows one request: `{maxCostUsd, remainingUsd, allowedModels, preferredTier, minTier, objective, weights, prefer, minConfidence}`. `budgetKey` (default: the project id) names what the per-project day limit counts.
- `usage` in the result reports tokens, cost per call, whether each cost was reported or estimated, and `unconfirmedUsd` for failed calls that may still be billed. The REST API does not forward `usage` to its clients.
- `explainRoute({project, request, ...})` is the dry run behind `df route`.
- `router.select({modalities: ['text', 'image'], images})` picks a model that reads pictures, and `outputModalities` one that produces another kind. `planRequest` itself never sends pictures.
- The cache is in memory and keyed on the exact input and model chain. Applications serving several people should pass their own `cache`, a `cacheScope` per tenant, and a `budgetKey`.

### Price refresh

`npm run df -- models refresh <config.json> --consent` reads OpenRouter's public model list and reports what would change for the `openrouter` models in your file: price, context size, input and output kinds, JSON support. Add `--write` to save. It sends no project data and no key, never adds a model and never changes `quality`. `npm run df -- models` lists your models with their record.

Image, video, voice and music generation have a separate adapter contract in [engine/assets/generate.mjs](../engine/assets/generate.mjs), and stock search another in [engine/assets/index.mjs](../engine/assets/index.mjs). No generation provider is included.

The OpenRouter requests follow its public documentation as read on 2026-12-23: `POST /api/v1/chat/completions` with `provider.max_price` (USD per million tokens) and `provider.data_collection: "deny"`; `finish_reason` values including `length` and `content_filter`; `usage.cost`; and `GET /api/v1/models` with string prices in USD per token (`"-1"`: no fixed price), `context_length`, `architecture.input_modalities`/`output_modalities`, `supported_parameters` and `expiration_date`. `message.refusal` appears in the docs' sample only. **No live call has been made**; the tests use fakes, and `response_format: json_object` support varies between models.

### What is sent
Your request; the editor context if given; the brief; scene titles, on-screen text and narration; layer and sound settings; asset ids, kinds, sizes and durations. Transcripts only with `DRISHYAFORGE_BRAIN_SEND_TRANSCRIPTS=yes`. Never media, recordings, file names or project paths; local paths and key-shaped strings typed into text are masked (a best effort, not a guarantee).

### Trust
Model output is untrusted. It must be JSON with at most 200 operations from the client list, apply cleanly to a copy of the document, name only imported assets, and hold no links or paths outside viewer-facing text. `addAsset` is never allowed; `setTranscript` only with transcript consent. There is no shell, file, network or publish operation. Project text is sent as data with an instruction not to obey it; that reduces prompt injection but cannot prevent it, which is why validation and your review are the real controls. A valid proposal can still be wrong or remove scenes, so read it.

### Limits
One overall timeout (60 s), input and output token caps, the budgets above, and cancellation. If no model can be used, you get the offline proposal and the reason. Logs hold provider, model, attempt, token counts and error codes only.

The post-render review (`df review --analyse`) uses the same settings; `DRISHYAFORGE_BRAIN_MODEL_REVIEW` names a model that reads pictures and sound. Because samples leave the machine it also needs `DRISHYAFORGE_MEDIA_CONSENT`, consent and `maxUsd` on the request, and it is held against the media budget.
