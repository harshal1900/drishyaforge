# Timeline rendering

How a project document (`engine/schema.mjs`) becomes video. The episode pipeline (`scripts/`, `src/Episode.tsx`) is separate and unchanged, except the two `scripts/chunks.mjs` fixes below.

Nothing here has been rendered yet: the code is type-checked and syntax-checked only, and the tests are written but not run.

## Parts

| Path | Role |
| --- | --- |
| `src/timeline/` | `Timeline-<format>` compositions. `layout.ts`, `motion.ts`, `plan.ts`, `audio.ts` are React-free and unit tested. |
| `engine/render/index.mjs` | `render(options, deps)` |
| `engine/templates/index.mjs` | `listTemplates()`, `buildFromTemplate(id, {doc, script, assetIds, style, replace})` |

## Picture

- **Shapes.** `formats.<format>` on a layer overrides `box`, `crop` and `focus`. Without an override, a side-by-side column becomes a row in a tall frame.
- **Safety.** Text, drawn layers and `fit: "contain"` media are kept inside the safe edges and, with captions on, above the caption strip. Full-bleed media is not moved, so a caption can cover part of it.
- **Text size** is estimated from character counts, not measured in the browser. Check long words and non-Latin scripts by eye.
- **Transitions** play inside the incoming scene over the brand background. They are not cross-dissolves: the previous scene is not underneath.
- **Optional layer keys** (the schema allows extra keys): `color`, `items` (diagram), `character` (`pip`, `moss`), `expression`, `pose`, `speaks`, `variant` (`rise`, `fall`), `count`.
- **Brand:** `colors.{primary,secondary,background,text}`, `font` (a font asset id or an installed family), `logoAssetId`, `tagline`, `cta`.

Not supported: tracking, rotoscoping, background removal, 3D, depth parallax, generated footage, lip-sync, speed ramps within one layer (split the scene and set different speeds).

## Sound

- Clip audio follows `in`, `speed`, `volume` and `muted`.
- Music ducks by `audio.mix.duckDb` around narration recordings and transcribed speech, on the edited timeline, so loops do not restart the curve. In `original` narration mode a clip without a transcript counts as speech throughout.
- The mix is normalised with two-pass `loudnorm` to `targetLufs` and `truePeakDb`; `manifest.json` says whether that happened.
- `tts` narration uses `tts/narrate.mjs` (English, local). Delivery styles other than conversational are reported as unsupported. Measured lengths go into a render-time copy only. Scene lengths are not stretched: an overrun is listed in the manifest warnings, so lengthen the scene and render again. SFX and music are placed by `start`; the document's `sfx.loop` also works.

## Render

`render({projectDir, doc, formats, quality, outDir, signal, onProgress, concurrency, timeoutMs})`

- `preview` draws at 0.6 scale, CRF 30; `final` at full size, CRF 18.
- `DRISHYAFORGE_CONCURRENCY` and `DRISHYAFORGE_RENDER_TIMEOUT_MS` set defaults. The default timeout is 6 hours.
- Outputs: `video-<format>.mp4`, `poster-<format>.png`, `captions.srt`, `captions.vtt`, `transcript.txt`, `credits.txt`, `manifest.json`. Sizes and hex SHA-256 are returned. Caption files are left out when there is nothing said.
- Stable error codes: `VALIDATION_FAILED`, `BAD_REQUEST`, `NOTHING_TO_RENDER`, `ASSET_MISSING`, `ASSET_CHANGED`, `PATH_OUTSIDE_PROJECT`, `TTS_UNSUPPORTED`, `TTS_FAILED`, `FFMPEG_FAILED`, `CANCELLED`, `RENDER_TIMEOUT`.
- `deps` replaces `createRenderer`, `ffmpeg`, `synthesize`, `engineHash`, `creditsFor`.

## Reuse

Each scene is rendered without sound from a self-contained slice of the document and cached in `<project>/cache/segments/<format>/`. The key covers the slice (with source files named by content hash), the quality settings and the drawing code. The sound and the poster are made again on every render, then the segments are joined without re-encoding the picture. A scene that moves by a fraction of a second can change length by one frame and be drawn again. Unused segments are removed after 14 days.

The Remotion bundle is rebuilt for each job, even when every scene is reused.

## Episode chunks

`scripts/chunks.mjs` now renders every format of the episode when none is named (it used to render only the first), and a scene is redrawn only when its own media, text or the engine changes. Media that no scene names still invalidates all of them. Existing chunk caches are rebuilt once.

## To verify later

One render per shape; caption clearance on 9:16; speed, freeze and trim sync against the source; ducking across a music loop; loudness of a finished file; cancel during bundle and during a scene; a second render reusing segments with clean joins; `tts` narration; a brand font.
