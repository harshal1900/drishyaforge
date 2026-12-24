# Timeline rendering

How a project document (`engine/schema.mjs`) becomes video. The episode pipeline (`scripts/`, `src/Episode.tsx`) is separate and unchanged, except the two `scripts/chunks.mjs` fixes below.

Nothing here has been rendered yet. The code is type-checked and compiled, and the tests use stand-ins for the renderer and FFmpeg.

## Parts

| Path | Role |
| --- | --- |
| `src/timeline/` | `Timeline-<format>` compositions. `layout.ts`, `motion.ts`, `plan.ts`, `audio.ts`, `boxes.ts` are React-free and unit tested. |
| `engine/style.mjs`, `engine/output.mjs` | Font, caption and export choices; output pixel sizes. |
| `engine/media/waveform.mjs` | Cached sound peaks ([REST_API.md](REST_API.md#waveforms)). |
| `engine/render/index.mjs` | `render(options, deps)` |
| `engine/templates/index.mjs` | `listTemplates()`, `buildFromTemplate(id, {doc, script, assetIds, style, replace})` |

## Picture

- **Shapes.** `formats.<format>` on a layer overrides `box`, `crop` and `focus`. Without an override, a side-by-side column becomes a row in a tall frame.
- **Safety.** Text, drawn layers and `fit: "contain"` media are kept inside the safe edges and, with captions on, above the caption strip. Full-bleed media is not moved, so a caption can cover part of it.
- **Text size** is estimated from character counts, not measured in the browser. Check long words and non-Latin scripts by eye.
- **Transitions** play inside the incoming scene and never change timing. All but `crossfade` play over the brand background. `crossfade` dissolves from the previous scene, held on its last frame.
- **Names, progress and spellings.** `brief.captions.speakerNames` names a narration line's speaker from the cast (`captionColor`) on the picture and in caption files. `brief.progressBar` (`{from?, to?}`) draws a bar along the bottom. `brief.narration.pronunciations` (or a line's own) changes what the voice reads, never the captions. A converted episode sets all three from its own settings.
- **Type.** `layer.style` and `brief.captions` set family, weight, colour and alignment from system font stacks; no fonts are bundled. A layer's family overrides the brand font.
- **Per shape.** `formats.<format>` may also set `scale` and `rotation`.
- **Optional layer keys** (the schema allows extra keys): `color`, `items` (diagram), `character` (`pip`, `moss`), `expression`, `pose`, `speaks`, `variant` (`rise`, `fall`), `count`.
- **Brand:** `colors.{primary,secondary,background,text}`, `font` (a font asset id or an installed family), `logoAssetId`, `tagline`, `cta`.

Not supported: tracking, rotoscoping, background removal, 3D, depth parallax, generated footage, lip-sync, speed ramps within one layer (split the scene and set different speeds).

## Sound

- Clip audio follows `in`, `speed`, `volume` and `muted`.
- A crossfade (unless `transitionIn.audio` is false) plays the outgoing clip past its cut, using the following source, against the incoming one with equal power.
- Music ducks by `audio.mix.duckDb` around narration recordings and transcribed speech, on the edited timeline, so loops do not restart the curve. In `original` narration mode a clip without a transcript counts as speech throughout.
- The mix is normalised with two-pass `loudnorm` to `targetLufs` and `truePeakDb`; `manifest.json` says whether that happened.
- `tts` narration uses `tts/narrate.mjs` (English, local). Delivery styles other than conversational are reported as unsupported. Measured lengths go into a render-time copy only. Scene lengths are not stretched: an overrun is listed in the manifest warnings, so lengthen the scene and render again. SFX and music are placed by `start`; the document's `sfx.loop` also works.

## Render

`render({projectDir, doc, formats, quality, outDir, signal, onProgress, concurrency, timeoutMs})`

- `preview` draws at 0.6 scale, CRF 30; `final` at `brief.export.resolution` (default 1080p), CRF 18. The frame rate is `timeline.fps`. `manifest.json` records the output sizes.
- `DRISHYAFORGE_CONCURRENCY` and `DRISHYAFORGE_RENDER_TIMEOUT_MS` set defaults. The default timeout is 6 hours.
- Outputs: `video-<format>.mp4`, `poster-<format>.png`, `captions.srt`, `captions.vtt`, `transcript.txt`, `credits.txt`, `manifest.json`. Sizes and hex SHA-256 are returned. Caption files are left out when there is nothing said.
- Stable error codes: `VALIDATION_FAILED`, `BAD_REQUEST`, `NOTHING_TO_RENDER`, `ASSET_MISSING`, `ASSET_CHANGED`, `PATH_OUTSIDE_PROJECT`, `TTS_UNSUPPORTED`, `TTS_FAILED`, `FFMPEG_FAILED`, `CANCELLED`, `RENDER_TIMEOUT`.
- `deps` replaces `createRenderer`, `ffmpeg`, `synthesize`, `engineHash`, `creditsFor`.

## Player preview

`Timeline` from `drishyaforge/timeline/Timeline.tsx` is the composition a render uses, so `@remotion/player` can show it:

```tsx
<Player component={Timeline} inputProps={{doc, format, files, mode: 'all'}}
  durationInFrames={Math.max(1, totalFrames(doc))} fps={doc.timeline.fps} compositionWidth={width} compositionHeight={height} />
```

`width` and `height` are the 1080p sizes from capabilities. `files` maps asset ids to URLs (`/api/v1/projects/<p>/assets/<id>/content`, a full URL or a blob URL). The application supplies `@remotion/player`, at the same version as `remotion`; it is not a dependency here. Narration set to `tts` is only recorded during a render, so a preview has captions but no voice for it. This has not been tried in a browser.

## Reuse

Each scene is rendered without sound from a self-contained slice of the document and cached in `<project>/cache/segments/<format>/`. The key covers the slice (with source files named by content hash, and the outgoing scene of a crossfade), the quality settings and the drawing code. The sound and the poster are made again on every render, then the segments are joined without re-encoding the picture. A scene that moves by a fraction of a second can change length by one frame and be drawn again. Unused segments are removed after 14 days.

The Remotion bundle is rebuilt for each job, even when every scene is reused.

## Episode chunks

`scripts/chunks.mjs` now renders every format of the episode when none is named (it used to render only the first), and a scene is redrawn only when its own media, text or the engine changes. Media that no scene names still invalidates all of them. Existing chunk caches are rebuilt once.

## To verify later

Crossfades in picture and sound; each font and caption style; 720p and 4K output; the player preview; waveforms from real files.

One render per shape; caption clearance on 9:16; speed, freeze and trim sync against the source; ducking across a music loop; loudness of a finished file; cancel during bundle and during a scene; a second render reusing segments with clean joins; `tts` narration; a brand font.
