# Third-party notices

The MIT licence in `LICENSE` covers DrishyaForge's own code and documentation only. This repository contains no third-party binaries, models, font files or media. `npm run setup` downloads the components below from their publishers, under their own terms. **Check them before you use or redistribute anything.** The full list of packages, models, voices and programs, with sizes and sources, is in [docs/LICENSE_INVENTORY.md](docs/LICENSE_INVENTORY.md).

| Component | Used for | Licence | What it means for you |
| --- | --- | --- | --- |
| [Remotion](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md) | rendering | Remotion License (not open source) | Free for individuals, for-profit organisations with up to 3 employees, non-profits and evaluation. **Larger companies need a paid company licence.** |
| FFmpeg, bundled inside Remotion's compositor package | encoding | Built with `--enable-gpl` and `--enable-libfdk-aac` | Used on your computer. That build should not be redistributed; do not ship `node_modules`. |
| Chrome Headless Shell, downloaded by Remotion | rendering | Chromium licences | Used on your computer. |
| [kokoro-js](https://github.com/hexgrad/kokoro) and [Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) model (optional) | narration | Apache-2.0 | The model is downloaded on first use. |
| [phonemizer](https://github.com/xenova/phonemizer.js), used by kokoro-js (optional) | pronunciation | Declares Apache-2.0, but builds on [eSpeak NG](https://github.com/espeak-ng/espeak-ng), which is **GPL-3.0** | If you redistribute an application that bundles the voice add-on, treat it as GPL-3.0 or get legal advice. `--no-voice` avoids it. |
| sharp / libvips, used by transformers.js (optional) | voice dependency | Apache-2.0 / LGPL-3.0 | Used on your computer. |
| mediabunny (inside Remotion) | media handling | MPL-2.0 | |
| caniuse-lite | build tool data | CC-BY-4.0 | |
| [Playwright](https://github.com/microsoft/playwright) and its Chromium (optional) | screen capture | Apache-2.0 / Chromium licences | |
| [pdf.js](https://github.com/mozilla/pdf.js) `pdfjs-dist` 6.5.438 with its fonts and CMaps, and [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas) 1.2.1, which contains Skia (optional `pdf` add-on, about 70 MB) | pictures and words of PDF pages | Apache-2.0; MIT (Skia: BSD-3-Clause); the bundled standard fonts and CMaps carry their own notices in the package | Installed from npm into your workspace; not shipped here. |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) and the Whisper models (optional; you install the program, `df whisperModel` downloads a model when you ask) | local transcription | MIT | |
| LibreOffice, Poppler `pdftoppm`, a full FFmpeg with libvidstab/libx264 (optional; yours, only run by the engine) | deck conversion, page pictures, LUTs and stabilisation | MPL-2.0; GPL; GPL builds | Never shipped or downloaded by DrishyaForge. |
| [eSpeak NG](https://github.com/espeak-ng/espeak-ng) (optional; yours, only run by the engine) | pronunciation of Hindi, Spanish, French, Italian, Portuguese | GPL-3.0 | Never shipped or downloaded by DrishyaForge. |
| Pronunciation spelling table after [misaki](https://github.com/hexgrad/misaki) | turning eSpeak's sounds into the local voice's | Apache-2.0 | A short table of replacements written from its behaviour, in `engine/audio/espeak.mjs`. |
| [Piper](https://github.com/OHF-Voice/piper1-gpl) `piper-tts` (optional; yours, only run by the engine) | Gujarati and English narration | GPL-3.0 | Never shipped or downloaded by DrishyaForge. |
| Piper voices you choose with `npm run voices` | narration | Gujarati `google-medium`: CC BY-SA 4.0 (credit; changed models keep the licence); English `ljspeech`: public domain; `joe`: CC0-1.0 | Downloaded only when you accept; see `addons/voices/models.json`. |
| [Indic Parler-TTS](https://huggingface.co/ai4bharat/indic-parler-tts) and [parler-tts](https://github.com/huggingface/parler-tts), with the [FLAN-T5](https://huggingface.co/google/flan-t5-large) tokenizer (optional; you install) | expressive Hindi, Gujarati, English | Apache-2.0 (the model page asks you to accept its terms) | About 3.8 GB model. Never shipped or downloaded by DrishyaForge. |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 1.22.0 (optional, `df detector install`) | runs the subject-detection models | MIT (its npm dependencies are MIT, BSD-3-Clause, Apache-2.0, ISC) | About 95 MB in the workspace. |
| [YuNet](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet) (optional) | face detection | MIT | 233 KB, fetched and checked by SHA-256. Its authors trained it on the WIDER FACE research data set. |
| [YOLOX-Nano](https://github.com/Megvii-BaseDetection/YOLOX) (optional) | object and person detection | Apache-2.0 | 3.7 MB, fetched and checked by SHA-256. Trained on COCO. |
| [U^2-Net-p](https://github.com/xuebinqin/U-2-Net), ONNX export published by [rembg](https://github.com/danielgatis/rembg) (optional) | salient region | Apache-2.0 | 4.6 MB, fetched and checked by SHA-256. Its authors trained it on the DUTS research data set. |
| [Noto Sans](https://github.com/notofonts) for Latin, Devanagari, Gujarati, Arabic and Hebrew, packaged by [Fontsource](https://fontsource.org) | type in renders | SIL Open Font License 1.1 | Installed with the engine, about 7 MB. The fonts may be used in commercial videos; do not sell the font files on their own. |
| Noto Sans SC, TC, JP and KR, packaged by Fontsource (optional, `df fonts install`) | Chinese, Japanese and Korean type | SIL Open Font License 1.1 | About 19 MB in the workspace. |
| [fontkit](https://github.com/foliojs/fontkit) 3.1.1 | measuring text | MIT | |
| React, TypeScript and other npm packages | | MIT, ISC, BSD, Apache-2.0 and similar | |

Project logo (`assets/`): DrishyaForge's own identity files, **not** covered by the MIT licence; do not use them to suggest your work is DrishyaForge or endorsed by it. The wordmark outlines were drawn from the Poppins typeface (SIL Open Font License 1.1); no font file is included.

**Remotion and automated products.** Individuals and companies of up to 3 people use Remotion free. Larger organisations that build video editors or prompt-to-video products, or embed the Remotion Player, need "Remotion for Automators", listed on [remotion.dev pricing](https://www.remotion.dev/docs/license/pricing) on 2026-12-23 as $0.01 per render with a $100 per month minimum. Verify on remotion.pro before relying on it; this note is not legal advice.

Fonts: the video styles name fonts already on your system (Avenir Next, Menlo, with fallbacks). Check your system's font licence for your use. Music and sound effects are generated by `scripts/sound.mjs`.

## Commercial restrictions, in short

Read on 2026-12-23; terms change, and this is not legal advice.

| Item | Restriction |
| --- | --- |
| Remotion | Free only while you are eligible (see above; count everyone working on the product). Client-side rendering sends telemetry. Do not let other people upload their own Remotion code for you to render |
| FFmpeg build in `node_modules` | GPL plus a non-free AAC encoder: do not redistribute images or bundles containing it |
| eSpeak NG (via the optional voice) | GPL-3.0 when redistributed |
| `@modelcontextprotocol/sdk`, `zod` (MCP server, installed separately) | MIT |

## Outside services (optional, none configured by default)

The adapters in `engine/providers/` and `engine/assets/` contain no vendor code. Using a service puts you under its terms and bills you directly.

| Service | Check before commercial use |
| --- | --- |
| OpenAI, OpenRouter, ElevenLabs | rights to generated output on your plan, permitted uses, voice consent, whether your input is kept or trains models |
| Pexels, Pixabay | free to use, but no resale of unaltered files; people, brands and trademarks may need separate permission; API terms ask for credit or a link |
| Wikimedia Commons, Freesound | each item has its own licence; some forbid commercial use or changes, and the record must be checked at the source |
| Openverse | each item has its own Creative Commons licence; some forbid commercial use or changes, and the record must be checked at the source |
| Wikipedia, Wikidata (source search) | Wikimedia asks for a contact in the User-Agent; Wikipedia text is CC BY-SA 4.0, Wikidata CC0 |
| SearXNG (your own instance; AGPL-3.0, not included) and the pages it finds | each page keeps its own terms and copyright; robots rules are followed |
| ComfyUI (your own server; GPL-3.0, not included) and the video model it loads | the model's licence governs the clips: see [docs/VIDEO_GENERATION.md](docs/VIDEO_GENERATION.md). The workflow files in `config/comfyui/` were written for this project from node names in ComfyUI's official template |

H.264, H.265 and AAC may carry patent licences separate from any software licence.
