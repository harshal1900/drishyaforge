# Outside voice, music, stock, picture and video services

Code: `engine/providers/`. Every service is off until you configure it with your own key. **No request has been sent to any of them.** The adapters are tested with a fake `fetch` only (`test/media-providers.test.mjs`); try each one with a small amount before relying on it.

## What happens before anything is sent

1. **Consent.** Set `DRISHYAFORGE_MEDIA_CONSENT=send-media-requests`. Interactive calls (REST, MCP, CLI) also need `consent` on the call. A speech server on this machine needs neither.
2. **Estimate.** `df estimate`, `POST …/generate/estimate` or `media_estimate` shows the charge from the price **you** configure. No price means the request is refused. A charged request must then carry `maxUsd` at or above the estimate.
3. **Limits.** `DRISHYAFORGE_MEDIA_MAX_COST_USD` (per request, default 0.50) and `DRISHYAFORGE_MEDIA_BUDGET_USD` (total, default 5). The record is `<workspace>/providers/ledger.json` (`DRISHYAFORGE_MEDIA_LEDGER_DIR` moves it for renders, so a service can keep one per customer). `DRISHYAFORGE_MEDIA_BUDGET_PERIOD` is `total` (default), `month` or `day`, in UTC; a hosted API defaults to `month`. These are estimates, so also set a spending limit in the provider's own account.

   `DRISHYAFORGE_PROJECT_BUDGET_USD` and `DRISHYAFORGE_JOB_BUDGET_USD` (unset: no cap; unreadable: nothing allowed) cap one project and one render job. The project cap covers voices, generation, transcription, frame review and remote planning; a resumed render keeps its job's cap. Amounts are held in the record before each call and stay counted when a call may have been billed. Records written before these caps carry no project and do not count towards them. The media total does not include planning, which has its own [daily limits](AI_BRAIN.md).
4. **Billing hook**, when an application connects one (below).

A paid request is repeated only when the service answers 429 or 503 (not processed), at most twice. A video job is polled only when asked, at most 240 times over two hours (2,000 times over six for ComfyUI), then recorded as `abandoned` and charged at the estimate.

`DRISHYAFORGE_MEDIA_TIMEOUT_MS` (default 180000) bounds each request.

## Configuration

Keys come from the environment only. They are never written to a project, the record or an error.

| Use | Settings |
| --- | --- |
| Speech, OpenAI-compatible (also local servers) | `DRISHYAFORGE_SPEECH_MODEL`, `_VOICE`; `_BASE_URL` (default OpenAI), `_API_KEY` (`OPENAI_API_KEY` is used for api.openai.com only), `_VOICES` (`am_puck=alloy,af_heart=coral`), `_INSTRUCTIONS=yes` if the model accepts `instructions`, `_USD_PER_1K_CHARS`, `_TERMS` |
| Speech, ElevenLabs | `ELEVENLABS_API_KEY`, `DRISHYAFORGE_ELEVENLABS_MODEL`, `_VOICE_ID`; `_VOICES`, `_USD_PER_1K_CHARS`, `_TERMS` |
| Speech recognition, OpenAI-compatible (also local servers) | `DRISHYAFORGE_TRANSCRIBE_MODEL`; `_BASE_URL` (default OpenAI), `_API_KEY` (`OPENAI_API_KEY` is used for api.openai.com only), `_USD_PER_MINUTE` |
| Narration order | `DRISHYAFORGE_VOICE_PROVIDERS=elevenlabs,openai-speech`. The built-in local voice is always last. |
| Music and sound effects (ElevenLabs) | `ELEVENLABS_API_KEY`; `DRISHYAFORGE_ELEVENLABS_MUSIC_USD_PER_MINUTE`, `_SFX_USD_PER_REQUEST`, `_MUSIC_MODEL`, `_TERMS` |
| Stock | Openverse needs no key; Wikimedia Commons needs none; `FREESOUND_API_KEY`; `PEXELS_API_KEY`; `PIXABAY_API_KEY` |
| Pictures | `DRISHYAFORGE_IMAGE_BASE_URL` (`https://openrouter.ai/api/v1`, `https://api.openai.com/v1` or a compatible server), `_MODEL`; `_API_KEY` (or `OPENROUTER_API_KEY` / `OPENAI_API_KEY` for their own hosts), `_USD_PER_IMAGE`, `_TERMS` |
| Video (OpenRouter) | `OPENROUTER_API_KEY`, `DRISHYAFORGE_VIDEO_MODEL`, `_USD_PER_SECOND`; `_BASE_URL`, `_API_KEY`, `_TERMS` |
| Video (your own ComfyUI) | `DRISHYAFORGE_COMFYUI_URL`, `_WORKFLOW`: [VIDEO_GENERATION.md](VIDEO_GENERATION.md) |

Speech recognition (`POST …/transcribe/estimate`, `/transcribe`, `df transcribe`) needs a model that answers `verbose_json` with word times. On 2026-12-23 OpenAI's reference gave that only for `whisper-1`, listed as shutting down on 2027-02-26; a local server with the same API avoids both the date and the charge. Files over 25 MB (our limit) are refused. The transcript is saved as a revision.

No model is chosen for you. Check that yours is still offered: on 2026-12-23 OpenAI's reference listed `tts-1`, `tts-1-hd` and `gpt-4o-mini-tts` as shutting down on 2027-01-06.

## Expressive narration

Each line's `delivery` goes to the first service in your order that has a documented control for it.

| Delivery | Built-in (Kokoro) | OpenAI-compatible with `_INSTRUCTIONS=yes` | ElevenLabs v3 or v4 | Other ElevenLabs models |
| --- | --- | --- | --- | --- |
| conversational | yes | yes | yes | yes |
| quiet, whisper, excited | no | instruction | audio tag | no |
| serious, sad, emphatic | no | instruction | no | no |

If no service can perform it, your first service reads the line conversationally, then the next, then the built-in voice, and the render carries a `DELIVERY_UNSUPPORTED` or `VOICE_FALLBACK` warning. An instruction or tag is a request to the model; listen before approving. Speed is limited to each service's range (ElevenLabs 0.7 to 1.2). Finished takes are reused for the same text, voice, delivery, speed and model, at no charge. Narration has no per-render `maxUsd`: estimate it first (`{"kind": "narration"}`; it prices the first service in line for each line, and a fallback may differ); the limits and the hook apply to every line. Interactive voice generation uses only the service that was estimated.

## Rights and labelling

Generated files are named `ai-…`, imported with origin `ai-generated` and a rights record holding the service, model, date and a hash of the request, not its text. The record stays **unverified** until you read the provider's terms and state what they allow, for example `DRISHYAFORGE_ELEVENLABS_TERMS=commercial,modify,redistribute`. That is your declaration, not a check by this software. Label AI voices and pictures where a platform or the law requires it.

| Service | Commercial use and restrictions |
| --- | --- |
| Openverse | Per item: Creative Commons licences as Openverse reports them; some forbid commercial use or changes and many need credit. Confirm on the item's page. |
| Wikimedia Commons | Per file, images and audio. CC0, public-domain mark and unported CC licences only; anything else is dropped. Unverified against the live API. |
| Freesound | Per sound: CC0, CC BY, CC BY-NC; other licences are dropped. Only the preview MP3 is downloaded. Unverified against the live API. |
| Pexels | Licence allows commercial use and changes without credit. Not allowed: selling or redistributing unaltered copies, use in trademarks, implied endorsement. API guidelines ask for a visible link to Pexels. |
| Pixabay | Content License allows use and adaptation without credit. Not allowed: distributing files as they are, use in trademarks; care with brands and people. The API requires 24 hour caching and forbids systematic mass downloads. |
| Built-in voice (Kokoro) | Apache-2.0 model and library; its pronunciation dependency builds on GPL-3.0 eSpeak NG. See [THIRD_PARTY_NOTICES](../THIRD_PARTY_NOTICES.md) before redistributing it. |
| ElevenLabs, OpenAI, OpenRouter and its models | **Not checked.** Terms depend on your plan and the model. Read them before commercial use. |

Free and openly licensed sources (your own files, the local catalog, Openverse, the built-in voice) are the default.

## The billing hook

An application that must require customer credits supplies one object, bound to one customer:

```js
reserve({operationId, provider, kind, estimatedUsd})   // -> {allowed: true, reservationId?} or {allowed: false, reason}
reconcile({operationId, reservationId, provider, kind, estimatedUsd, actualUsd, estimated, outcome})  // 'done' | 'failed' | 'unknown'
release({operationId, reservationId, provider, kind, estimatedUsd, reason})                            // nothing was charged
```

`reserve` runs before the request. A failure that cannot have been charged releases; anything else reconciles, with the reported cost when there is one and the estimate (`estimated: true`) otherwise. Free requests do not call it. Margins and prices belong to the application: it may refuse in `reserve`.

- REST (hosted mode): pass `hosted.billingFor(user)`. Without it these routes answer `NOT_ENTITLED`. The record is kept per tenant.
- In code: `createMediaService({billing, dir})`.
- Render worker (one customer per process): `setBillingHook(hook)` before the job. Set `DRISHYAFORGE_BILLING_REQUIRED=yes` so that a process without a hook refuses every charged call (narration then uses the built-in voice).
- Under `DRISHYAFORGE_BILLING_REQUIRED=yes`, a render uses outside voice services only if the render request carried consent and a ceiling at least as high as the narration estimate (`mediaConsent: true`, `maxMediaUsd` on `POST /projects/:id/jobs`; get the estimate from `generate/estimate` with `kind: "narration"`). Otherwise the built-in voice reads and the job says so. A retry does not carry the consent over. A render accepted through a hosted service is marked to be charged: a worker without a billing hook, including the one the API server spawns, reads it with the built-in voice, so charged voices need `startWorkers: false` and your own worker.

## Using it

`npm run df -- providers | search | add | estimate | generate | generation | generations | generationCancel | motion`; REST `GET /api/v1/providers` and `POST /api/v1/projects/{id}/media/search`, `/media`, `/generate/estimate`, `/generate`, `/generate/jobs/{jobId}`; MCP `provider_status`, `media_search`, `media_add`, `media_estimate`, `media_generate`, `media_job`.

## Verification of request shapes (2026-12-23, documentation only)

| Call | Source |
| --- | --- |
| `POST /audio/speech`, `POST /images/generations` | developers.openai.com API reference |
| Text to speech, music, sound effects; audio tags and speed range | elevenlabs.io/docs |
| Pexels photo and video search, licence | pexels.com/api/documentation, pexels.com/license |
| Pixabay image and video search, licence summary | pixabay.com/api/docs, pixabay.com/service/license-summary |
| Image and video APIs | openrouter.ai/docs/guides/overview/multimodal |
| Openverse | **Not confirmed**: only parameter names could be read |

`engine/assets/generate.mjs` remains a separate contract for adapters you write yourself; the built-in services above do not use it.

## Local Piper voice and stated languages

Add `piper` to `DRISHYAFORGE_VOICE_PROVIDERS`, set `DRISHYAFORGE_PIPER_BIN` to the program you installed and `DRISHYAFORGE_PIPER_VOICES` to JSON such as `{"hi": {"model": "/path/voice.onnx"}}`. A delivery needs a `speakers` entry for it, for example `{"de": {"model": "…", "speakers": {"whisper": 7}}}`. Piper is GPL-3.0 (the earlier rhasspy/piper is MIT); each voice model has its own licence, which you check and may record in `DRISHYAFORGE_PIPER_TERMS`. Only mock tested: it has not been run.

`DRISHYAFORGE_SPEECH_LANGUAGES` and `DRISHYAFORGE_ELEVENLABS_LANGUAGES` (for example `en,hi,gu`) state what the configured model speaks; a line in another language is not sent to it.

## Local recognition and alignment

`DRISHYAFORGE_WHISPER_BIN` and `DRISHYAFORGE_WHISPER_MODEL` point at whisper.cpp's `whisper-cli` and a model; input is a 16 kHz WAV and each word keeps a confidence. `DRISHYAFORGE_MFA_BIN` and `DRISHYAFORGE_MFA_MODELS` (`{"hi": {"dictionary": "…", "acoustic": "…"}}`) align known text with Montreal Forced Aligner, which gives no scores. Neither has been run here.

## Your own expressive voice, and listening tools

- `DRISHYAFORGE_EXPRESSIVE_MODULE` (absolute path) with `DRISHYAFORGE_EXPRESSIVE_ENABLED_BY` (your name): a module whose default export is `{id, local: true, languages, deliveries, synthesize(request) -> {file: WAV}}`. It runs as your code with your permissions. It is used for narration only for the languages it lists, after the services in `DRISHYAFORGE_VOICE_PROVIDERS` unless named there.
- `DRISHYAFORGE_WHISPER_BIN` and `DRISHYAFORGE_WHISPER_MODEL` enable `df transcribeLocal`; `DRISHYAFORGE_MFA_BIN` and `DRISHYAFORGE_MFA_MODELS` (`{"en":{"dictionary":"…","acoustic":"…"}}`) enable `df alignLocal`. Nothing is installed or downloaded for you, and none of these has been run against real audio here.
