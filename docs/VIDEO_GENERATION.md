# Generated video and motion

Real subject motion (steam rising, something pouring, a product turning) comes from a video model. The engine ships none and chooses none. Without a provider it says so; it never presents a camera pan, zoom or placeholder as generated motion, and a final render refuses a motion request that was not fulfilled.

**Status:** source only. The adapters are tested against a fake server on this computer. No ComfyUI server, model or video service has been contacted and no video has been generated.

## Using it

1. `df motion <project> input.json` with `{"sceneId": "s1", "layerId": "still", "intent": "rise"}` (or `sceneId` and `description` to start from words). MCP `motion_propose`, REST `POST /api/v1/projects/{id}/motion`. It answers the operations that record the wish, the video request, and whether a provider can make it.
2. Apply the operations. The layer now holds `generatedMotion`; previews still show the still, and a final render answers `MOTION_NOT_GENERATED`.
3. Put the request in a file: `df estimate`, then `df generate` (with `--consent` and `--max-usd` when the service is remote or charged).
4. `df generation <project> <jobId>` until done. The clip is imported with its provenance, and `placement` holds the operations that put it on the timeline; apply them after looking at it.
5. `df generations <project>` lists jobs; `df generationCancel <project> <jobId>` stops one (ComfyUI only).

Intents: `ambient`, `turn`, `pour`, `fall`, `rise`, `splash`, `flow`, `open`, `handle`, `custom` (needs a description). They describe movement, not genres or stories. A product variant asks for motion on its stills with `"motion": {"intent": "ambient", "roles": {"hook": "turn"}}`; those shots lose the template's camera push.

One clip is made per request, shaped for the first output format unless you give `aspect`. A picture under a no-derivatives licence is refused. A clip made from a picture carries that picture's restrictions; if the picture's rights are unrecorded, so are the clip's.

## ComfyUI (your own machine or a GPU notebook)

| Setting | Meaning |
| --- | --- |
| `DRISHYAFORGE_COMFYUI_URL` | Server address. Plain `http` only on this computer; elsewhere `https` |
| `DRISHYAFORGE_COMFYUI_WORKFLOW` | `wan22-ti2v-5b`, or your own workflow file in API format (text to video) |
| `DRISHYAFORGE_COMFYUI_I2V_WORKFLOW` | Your image-to-video workflow (the preset brings its own) |
| `DRISHYAFORGE_VIDEO_MODEL`, `_LICENSE` | Recorded model name and licence for your own workflow |
| `DRISHYAFORGE_VIDEO_TERMS` | What you have checked the licence allows: `commercial,modify,redistribute,attribution`. Unset: the clip is recorded as unverified |
| `DRISHYAFORGE_VIDEO_USD_PER_SECOND` | Needed for a server on another machine (`0` is a valid price). Free on this computer |
| `DRISHYAFORGE_COMFYUI_API_KEY` | Sent as a bearer token, for a server behind your own authenticating proxy |
| `DRISHYAFORGE_COMFYUI_FPS`, `_FRAME_STEP`, `_NEGATIVE` | Frame rate (24), frame-count step (4; frames are a multiple plus 1) and negative prompt |

A workflow uses `{{prompt}}` (required), `{{image}}` (required for image to video), `{{negative}}`, `{{seed}}`, `{{width}}`, `{{height}}`, `{{frames}}`, `{{fps}}`, and must end in `SaveVideo` (or any node that saves an MP4). Sizes: 1280×704, 704×1280, 768×960, 960×960. The server needs a remote server's consent switch (`DRISHYAFORGE_MEDIA_CONSENT`) unless it is on this computer.

ComfyUI has no sign-in of its own: do not expose it to a network. ComfyUI is GPL-3.0; the engine only speaks HTTP to it and contains none of it.

## Other services

- **OpenRouter** (paid): `DRISHYAFORGE_VIDEO_MODEL`, `OPENROUTER_API_KEY`, `DRISHYAFORGE_VIDEO_USD_PER_SECOND`. A picture is sent as the first frame; whether the model accepts one depends on the model. No cancel request is documented.
- **Choosing:** `provider` in the request, else `DRISHYAFORGE_VIDEO_PROVIDER`, else ComfyUI when its address is set, else OpenRouter. Never a silent fallback.
- **Your own:** `registerVideoProvider(id, factory)` from `engine/providers/generators.mjs`; the contract is described there.

## Open models and their licences

Read on 2026-12-24 from the pages linked. Terms change and this is not legal advice. Check the licence of the exact files you download, including text encoders and LoRAs.

| Model | Code / weights | Restrictions that matter | Text / image to video |
| --- | --- | --- | --- |
| [Wan 2.2 TI2V-5B](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B) | Apache-2.0 / Apache-2.0 | none beyond Apache-2.0; its card asks you not to share harmful content | both, one model |
| [LTX-2 / LTX-2.x](https://ltx.io/model/license) | Apache-2.0 / LTX community licence | paid licence from US$10M annual revenue (group-wide); no use in a product competing with Lightricks | both |
| [LTX-Video](https://huggingface.co/Lightricks/LTX-Video) (older) | – / "other", a licence file per release | not read here: read the file for your release | both |
| [CogVideoX-2B](https://huggingface.co/zai-org/CogVideoX-2b) | Apache-2.0 / Apache-2.0 | none beyond Apache-2.0 | text |
| [CogVideoX-5B](https://huggingface.co/zai-org/CogVideoX-5b/raw/main/LICENSE) | – / CogVideoX licence | commercial use needs registration; free up to 1 million visits a month | text (a separate I2V release exists; its terms were not read) |
| [HunyuanVideo 1.5](https://huggingface.co/tencent/HunyuanVideo-1.5/raw/main/LICENSE) | Tencent community licence | **not licensed in the EU, UK or South Korea, outputs included**; a licence above 100M monthly users | both |
| [Mochi 1](https://huggingface.co/genmo/mochi-1-preview) | Apache-2.0 / Apache-2.0 | none beyond Apache-2.0; large memory need | text only |

**Recommended: Wan 2.2 TI2V-5B.** It is the only one here that is Apache-2.0 for code and weights and does both text and image to video, and ComfyUI runs it with built-in nodes. Vendor figures, not measured here: the model card names a 24 GB GPU for its own script at 720p and 24 fps; [ComfyUI's page](https://docs.comfy.org/tutorials/video/wan/wan2_2) says 8 GB suffices with its offloading.

## Cloud acceptance for the recommended model

Run on a GPU you already have at no charge. Do not buy credits. Hosted notebooks change their rules: check that yours allows running a server inside a session before you start (free tiers may restrict web interfaces).

1. Install ComfyUI from its repository on the GPU host, recent enough to have `Wan22ImageToVideoLatent` and `SaveVideo`.
2. Download the three files named on ComfyUI's page: `wan2.2_ti2v_5B_fp16.safetensors` into `models/diffusion_models`, `wan2.2_vae.safetensors` into `models/vae`, `umt5_xxl_fp8_e4m3fn_scaled.safetensors` into `models/text_encoders`. Record their licences and checksums.
3. Start it on loopback: `python main.py --listen 127.0.0.1 --port 8188`.
4. Run the engine on the same host: `DRISHYAFORGE_COMFYUI_URL=http://127.0.0.1:8188`, `DRISHYAFORGE_COMFYUI_WORKFLOW=wan22-ti2v-5b`, `DRISHYAFORGE_VIDEO_TERMS=commercial,modify,redistribute`.
5. `df providers` shows `comfyui`. Import a picture you own, then follow "Using it" once for image to video (`rise`) and once from words.
6. Check, and record the results:
   - the server accepts both preset workflows (they were written from the official template and never run);
   - the MP4 is found, imported and plays; its size, frame count and length match the request;
   - the source picture's shape and labels survive (cropping at other aspects included);
   - cancel stops a running job; a restarted server ends the job as `expired`;
   - wall time, peak GPU memory, and whether 5 s fits the GPU;
   - a final render with the placed clip, and `credits.txt` and the rights report naming it as AI-generated.
