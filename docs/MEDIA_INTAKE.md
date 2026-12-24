# Presentations, captures, transcripts and picture tools

Everything here is optional. Nothing is installed or downloaded unless you ask, and a feature that lacks its tool is refused with a message saying what to set up. `npm run doctor` (installed package: `npx drishyaforge doctor`) lists what is ready.

`df` below means `npm run df --` in a checkout and `npx drishyaforge` in a project that installed the package.

| Feature | Needs | Without it |
| --- | --- | --- |
| Words and notes of `.pptx` | nothing | — |
| Words of a PDF | nothing for simple single-byte fonts; the PDF add-on for composite fonts (many scripts) | composite-font PDFs are refused |
| Pictures of PDF pages | the PDF add-on, or your `pdftoppm` | supply a picture of each page |
| `.ppt`, `.pps`, `.odp`, `.key` | your LibreOffice | export to PPTX or PDF yourself |
| Page captures | the capture add-on | supply screenshots or recordings |
| Local transcription | your whisper.cpp and a model | import SRT, VTT or word-timing JSON |
| LUTs, stabilisation, motion analysis | your full FFmpeg | refused |

## Presentations

```bash
npm run setup -- --addon pdf           # installed package: npx drishyaforge setup --addon pdf
df slidePages <project> deck.pdf       # one picture asset per page
df slides <project> deck.pdf <assetId> <assetId> ...
```

- **PDF add-on:** pdf.js 6.5.438 (Apache-2.0) and `@napi-rs/canvas` 1.2.1 (MIT), about 70 MB, from the lockfile in `addons/pdf/`, installed into `<workspace>/addons/pdf/`. Binaries exist for Windows, macOS and Linux (x64 and arm64). It runs in a separate process.
- **pdftoppm** (Poppler, GPL; yours, not shipped): set `DRISHYAFORGE_PDFTOPPM` to the program. It is preferred when set. `DRISHYAFORGE_PDF_RENDERER=pdfjs|pdftoppm` names one outright; a renderer you named is never replaced by the other.
- **LibreOffice** (MPL-2.0; yours, not shipped): set `DRISHYAFORGE_SOFFICE`, for example `/Applications/LibreOffice.app/Contents/MacOS/soffice`, `/usr/bin/soffice`, or `C:\Program Files\LibreOffice\program\soffice.com`. It runs headless on a copy, with a fresh profile that disables macros. Check the result: fonts you lack are substituted, animations and video are lost, and its Keynote support is partial. A document can link to outside content; convert only files you trust not to phone home, or convert on a machine without network access.

Speaker notes become narration. Pictures are matched to slides by order. A scanned PDF has no words to read, and encrypted files are refused. Legacy `.ppt` and other converted formats are not accepted by hosted or remote callers.

## Page captures

```bash
npm run setup -- --capture             # Playwright 1.66.0 (Apache-2.0) and its Chromium
df captureRun <project> steps.json
```

`steps.json`:

```json
{"url": "http://localhost:4173/", "scenarios": [{"name": "main", "steps": [
  {"waitFor": "#app", "shot": "start", "mark": {"button": "#go"}, "says": "Press Go."},
  {"click": "#go"}, {"waitFor": "#result", "shot": "result"}]}]}
```

The pictures are imported into the project and scenes are proposed; apply them like any proposal. A marked element is zoomed into.

Limits, by design:

- Only `waitFor`, `click`, `shot`, `mark`, `pause` and `says`. No commands, scripts, typing or sign-in. Clicks are real: list only pages that are safe to click through.
- A fresh browser profile, no downloads. A page on this computer can reach only this computer; a page elsewhere cannot reach into this computer. Blocked hosts are listed in the result, and a page that redirects away fails.
- A page on another machine: a person adds `--allow-remote` in a terminal.
- REST (`POST projects/:id/capture/run`) and MCP (`capture_run`) work only when the person set `DRISHYAFORGE_CAPTURE=on`, and only for pages on this computer. Hosted and remote-MCP callers are refused.
- The page must already be running. To start a demo server or read page messages, use your own settings file with `npm run capture` ([capture/README.md](../capture/README.md)); that file is code you trust.

## Transcripts and cuts

1. Install [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (MIT): macOS `brew install whisper-cpp`; Windows: a release archive from its GitHub page; Linux: build it with CMake. The program is `whisper-cli`.
2. Get a model. `df whisperModel` lists them; a person runs `df whisperModel base` to download one (tiny 78 MB, base 148 MB, small 488 MB; `.en` variants hear English only). Each is pinned to one revision of `ggerganov/whisper.cpp` on Hugging Face (MIT) and kept only if its SHA-256 matches. It is stored in `<workspace>/models/whisper/`.
3. Set `DRISHYAFORGE_WHISPER_BIN` to `whisper-cli` and `DRISHYAFORGE_WHISPER_MODEL` to `base` (or the path of your own model).
4. ```bash
   df transcribeLocal <project> <assetId> hi > transcript.json
   df apply <project> transcript.json
   df cuts <project> <assetId> > cuts.json
   df apply <project> cuts.json
   ```

Sound never leaves the machine. Recordings up to four hours are accepted. Cuts never take part of a word; every step makes a revision you can restore. Small models make mistakes, especially outside English: read the transcript before cutting. The built-in filler list is English; for another language give your own, for example `{"fillerWords": ["मतलब"]}` as the third argument of `df cuts`.

## LUTs, stabilisation and sound clean-up: a full FFmpeg

The FFmpeg that ships with the engine is small. Install a fuller one and set `DRISHYAFORGE_FFMPEG` to its path. The engine asks it once per use which filters and encoders it has and refuses what it lacks.

- macOS: a Homebrew formula with libvidstab (`brew install ffmpeg-full`, or `ffmpeg` where it includes it). Windows: a "full" build listed on ffmpeg.org. Ubuntu/Debian: `apt install ffmpeg`. Check with `ffmpeg -filters | grep -E "vidstab|lut3d"`.
- Builds with libx264 or libvidstab are GPL. You install them; the engine only runs them.

```bash
df derive <project> <assetId> lut look.cube 0.7       # 1D or 3D .cube, optional strength
df derive <project> <assetId> stabilize               # or options.json: {"shakiness": 1-10, "smoothing": frames}
```

Both make a new copy (8-bit H.264) and keep the original; point the layer at the new asset. A transcript belongs to the asset it was made from, so copy it to the new one if you cut by words. LUTs expect the colour space they were made for; HDR or log footage is not converted first.

`stabilize` corrects shake and rotation in two passes (vidstab), enlarging slightly so no border shows. `framing_propose` with `analyse` instead stores editable per-frame shifts, sideways and up and down only.

Sound clean-up that the bundled FFmpeg lacks (noise reduction, equaliser, compressor, high-pass) runs on yours, both in `derive cleanup` and in the render mix. Without it, the mix says what it left out.

## Verification still to do on real media

CI runs a tiny PDF through the add-on, and on Ubuntu the stabilisation, motion-analysis and LUT command lines through a real FFmpeg. Not yet run on real media: LibreOffice conversion, a real capture in Chromium, whisper.cpp, and the look of stabilised or graded footage.
