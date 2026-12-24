# Dependency and licence inventory

Taken 2026-12-24 from the lockfiles, the download catalogues in the source and [third-party notices](../THIRD_PARTY_NOTICES.md). Licences are what each publisher declares; they were not audited file by file, terms change, and this is not legal advice. Nothing third-party is stored in this repository. "Not recorded" means the size was never measured here.

## Read these before commercial use

| Item | Condition |
| --- | --- |
| Remotion (required to render) | Not open source. Free for individuals, for-profit organisations of up to 3 employees, non-profits and evaluation; larger companies need a company licence. Video editors, prompt-to-video products and embedders may need "Remotion for Automators" (listed 2026-12-23 as $0.01 per render, $100 a month minimum) |
| FFmpeg inside Remotion's compositor packages | `--enable-gpl` and `--enable-libfdk-aac`: use it, do not redistribute `node_modules`, images or bundles containing it |
| Voice add-on | `phonemizer` declares Apache-2.0 but builds on eSpeak NG (GPL-3.0): treat a redistributed bundle as GPL-3.0 or get advice. libvips is LGPL-3.0 |
| Gujarati Piper voice | CC BY-SA 4.0: credit, and a changed model keeps the licence |
| Subject-detection models | Permissive licences; trained on WIDER FACE (research), COCO and DUTS (research) data with their own terms |
| Video model you connect | Its licence governs the clips: some have revenue limits (LTX-2: US$10M), territory exclusions (HunyuanVideo: EU, UK, South Korea, outputs included) or registration ([VIDEO_GENERATION.md](VIDEO_GENERATION.md)) |
| Indic Parler-TTS | Apache-2.0, but you must accept the model page's terms with your own account |
| Voices not offered | Piper Hindi `pratham`/`priyamvada` (CC BY-NC-SA), `rohan` (terms unverified), Piper `lessac` and its derivatives, `facebook/mms-tts` (CC BY-NC) |
| Codecs | H.264, H.265 and AAC may need patent licences separate from software licences |

## npm: installed with the engine (`package-lock.json`, 302 entries, 2 marked development)

| Packages | Licence | Notes |
| --- | --- | --- |
| `remotion`, `@remotion/*` 4.0.550 (including per-platform compositors) | Remotion License | above |
| `react`, `react-dom` 19.3.1; most other packages (236) | MIT | |
| 14 packages / 16 packages | ISC / BSD-2-Clause, BSD-3-Clause, 0BSD | |
| `typescript` (development), `@webassemblyjs/leb128`, `@xtuc/long`, `baseline-browser-mapping`, `human-signals` | Apache-2.0 | |
| `mediabunny` and its AAC, FLAC, MP3 encoder packages | MPL-2.0 | file-level copyleft: publish changes to those files |
| `caniuse-lite` | CC-BY-4.0 | data; credit if redistributed |
| `argparse` / `graceful-fs` / 2 others | Python-2.0 / BlueOak-1.0.0 / Unlicense | |
| `@fontsource-variable/noto-sans` 5.3.1, `-arabic` 5.3.1, `-devanagari` 5.3.2, `-gujarati` 5.3.1, `-hebrew` 5.3.1 | SIL OFL 1.1 | about 7 MB; usable in commercial videos; do not sell the font files alone |
| `fontkit` 3.1.1 | MIT | |

Development only: `esbuild` 0.28.1 (MIT), `typescript` 5.9.3, `@types/react` 19.3.4 (MIT). `package.json` overrides `semver@7.5.3` to 7.8.6 (ISC).

## npm: optional add-ons (own lockfiles, `addons/<name>/`)

| Add-on | Direct packages | Licences in the lockfile | Size |
| --- | --- | --- | --- |
| `tts` (and legacy `tts/`) | `kokoro-js` 1.2.1; overrides `sharp` 0.35.6, `tar` 8.1.12 | 77 entries: MIT, Apache-2.0 (incl. `@huggingface/transformers`, `phonemizer`, `sharp`), LGPL-3.0-or-later (libvips binaries), BSD-3-Clause, ISC, BlueOak, 0BSD | not recorded; the model is below |
| `mcp` (and legacy `mcp/`) | `@modelcontextprotocol/sdk` 1.32.3, `zod` 4.6.7 | 95 entries: MIT, ISC, BSD | not recorded |
| `capture` (and legacy `capture/`) | `playwright` 1.66.0 | Apache-2.0; its Chromium under Chromium licences | browser size not recorded |
| `pdf` | `pdfjs-dist` 6.5.438, `@napi-rs/canvas` 1.2.1 | Apache-2.0, MIT (Skia inside: BSD-3-Clause); bundled standard fonts and CMaps carry their own notices | about 70 MB |
| `subject-detection` | `onnxruntime-web` 1.22.0 | MIT, BSD-3-Clause, Apache-2.0, ISC | about 95 MB |
| `fonts-cjk` | `@fontsource-variable/noto-sans-sc`, `-tc`, `-jp`, `-kr` 5.3.2 | SIL OFL 1.1 | about 19 MB |

## Models and voices

None is bundled. Each is fetched only when a person asks, except the Kokoro model, which the voice add-on fetches on first use.

| Model | Licence | Size | Source and pin | Commercial notes |
| --- | --- | --- | --- | --- |
| YuNet 2023mar (faces) | MIT | 233 KB | `opencv/opencv_zoo`, commit and SHA-256 | WIDER FACE training data |
| YOLOX-Nano 0.1.1rc0 | Apache-2.0 | 3.7 MB | `Megvii-BaseDetection/YOLOX` release, SHA-256 | COCO training data |
| U^2-Net-p | Apache-2.0 | 4.6 MB | ONNX from `danielgatis/rembg` release, SHA-256 | DUTS training data |
| Kokoro-82M ONNX, plain or timestamped | Apache-2.0 | about 326 MB each | `onnx-community`, revision and SHA-256 as a voice pack; the add-on's own first-use download is by name, not revision | |
| Piper `gu_IN-google-medium` | CC BY-SA 4.0 | 77 MB | `rhasspy/piper-voices`, revision and SHA-256 | credit OpenSLR 78 (Google) and the voice's publisher; share-alike |
| Piper `en_US-ljspeech-medium` | public domain | 64 MB | same | |
| Piper `en_US-joe-medium` | CC0-1.0 | 63 MB | same | |
| Whisper `tiny`, `base`, `small` and `.en` | MIT | 78 to 488 MB | `ggerganov/whisper.cpp` on Hugging Face, revision and SHA-256 | |
| Indic Parler-TTS; FLAN-T5 tokenizer files | Apache-2.0 | about 3.8 GB; small | `ai4bharat/indic-parler-tts`, `google/flan-t5-large`; you download at the revision in [VOICE.md](VOICE.md) | accept the gate; emotions untested in the three languages |
| Wan 2.2 TI2V-5B (recommended for video) with its VAE and UMT5 text encoder | Apache-2.0 (model); check each file | not recorded | you download for your ComfyUI | |
| Aligner models for Montreal Forced Aligner; other models you name | your responsibility | | you supply | terms differ per model and language |

## Programs you install (never shipped or downloaded by DrishyaForge, except where said)

| Program | Licence | Used for |
| --- | --- | --- |
| Chrome Headless Shell (downloaded by Remotion during setup) | Chromium licences | rendering |
| Full FFmpeg with libvidstab/libx264 | LGPL or GPL by build | stabilisation, LUTs, sound clean-up |
| Poppler `pdftoppm` | GPL | PDF pages (alternative to the add-on) |
| LibreOffice | MPL-2.0 | `.ppt`, `.odp`, `.key` |
| whisper.cpp | MIT | transcription |
| Montreal Forced Aligner | MIT | alignment |
| eSpeak NG | GPL-3.0 | pronunciation in other languages |
| Piper `piper-tts` 1.9.2 | GPL-3.0 | Gujarati and English voices |
| `parler-tts` (pinned commit), PyTorch, `soundfile` | Apache-2.0; BSD-style; BSD-3-Clause | Indic Parler-TTS |
| ComfyUI | GPL-3.0 | video generation; only spoken to over HTTP |
| ClamAV | GPL-2.0 | upload scanning; signatures from its publisher |
| SearXNG | AGPL-3.0 | optional source search, your instance |
| Node.js 22.18+ | MIT and bundled components | running the engine |

## Container and CI

- Base image `node:24.24.0-bookworm-slim`, pinned by digest (Debian components under their own licences).
- Debian packages from the live repository, not pinned: browser libraries, `git`, `curl`, `python3`, Liberation and Noto fonts, and optionally ClamAV. An image built from the Dockerfile includes GPL software and, after `npm ci`, the Remotion FFmpeg build: do not publish it without checking those terms. CI builds it and publishes nothing.
- GitHub Actions `actions/checkout`, `setup-node`, `cache`, `upload-artifact` at `v4` (MIT, not pinned to a commit).

## Outside services

All optional and off by default; using one puts you under its terms and may bill you: OpenAI, OpenRouter, ElevenLabs, OpenAI-compatible endpoints; Pexels, Pixabay, Freesound, Openverse, Wikimedia Commons (each item has its own licence); Wikipedia (text CC BY-SA 4.0) and Wikidata (CC0); Google Colab, Kaggle, GitHub Codespaces and Actions. Details: [third-party notices](../THIRD_PARTY_NOTICES.md), [providers](PROVIDERS.md).

## Project material

DrishyaForge's code and documentation are MIT. Its logo files (`assets/`) are not covered by that licence; the wordmark outlines were drawn from Poppins (OFL 1.1). The misaki-derived pronunciation table (`engine/audio/espeak.mjs`) is Apache-2.0 origin. The ComfyUI workflows in `config/comfyui/` were written for this project. Music and effects are generated by `scripts/sound.mjs`.
