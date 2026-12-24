# Architecture

One engine, many callers. `df episode <folder>` turns a legacy episode into an engine project through ordinary operations (`engine/legacy.mjs`): words, order, cast, pictures, takes, sound and claims carry over, each scene is drawn by its own legacy template (a `legacy` layer, `engine/legacy-layer.mjs`), and what is left out is listed. `--layers` makes plain layers instead, which are edited piece by piece but look different. A legacy scene can be shortened at its end but not split or cut at its start. The existing episode pipeline (`scripts/`, `src/`) is unchanged; the project engine in `engine/` adds editing of supplied footage, revisions, approvals and a REST API on top of the same Remotion, FFmpeg and voice tools.

```
CLI (engine/cli.mjs)   MCP (mcp/)   REST API (api/)   AI planner (engine/brain/)
                          \            |            /
                            engine/index.mjs  (createEngine)
        schema · ops · timing · store (revisions, approvals, sources) · jobs -> worker
                                        |
          render/ (compile + Remotion composition in src/timeline/) · media/ · audio/ · assets/
```

## Project document (schemaVersion 1)

Defined and checked in [schema.mjs](../engine/schema.mjs). Times are seconds; boxes are fractions 0 to 1.

- `brief`: `genre`, `goal`, `audience`, `durationTargetSeconds`, `formats[]`, `language`, `style`, `captions{enabled,size}`, `narration{mode,voice,speed,delivery}`, `brand{name,colors{primary,secondary,background,text},font,logoAssetId,tagline,cta}`.
- `assets[]`: `id`, `kind` (video, image, audio, font, document), `file` (relative to the project), `sha256`, `bytes`, `width`, `height`, `duration`, `fps`, `hasAudio`, `origin`, `rights`.
- `timeline.scenes[]`: `id`, `title`, `role`, `duration`, `transitionIn{type,seconds}`, `layers[]`, `narration[]`.
- Layer (back to front): `id`, `type`, `assetId`, `text`, `highlight[]`, `at`, `duration`, `in`, `speed`, `ramp[{t,speed}]` (instead of `speed`), `freezeAt`, `volume`, `muted`, `box`, `crop`, `fit` (cover, contain), `focus{x,y}`, `zoom[{t,scale,x,y}]`, `opacity`, `scale`, `rotation`, `fadeIn`, `fadeOut`, `mask` (none, circle, rounded, rect, ellipse, or `{type,box,points,feather}`), `grading{contrast,brightness,saturation,temperature}`, `blend{mode}`, `focusTrack[{t,x,y}]` and `stabilize{keys}` (source seconds; written by framing), `enter`, `exit`, `colorGrade` (none, warm, cool, moody, vivid), `formats{<format>:{box,crop,focus}}`.
- Narration line: `id`, `text`, `at`, `seconds`, `voice`, `speed`, `delivery`, `emphasis[]`, `pauseAfter`, `muted`, `volume`, `assetId` (recorded take).
- `audio`: `music[]` and `sfx[]` items `{id, assetId, start, gainDb, fadeIn, fadeOut, loop, muted}`, `mix{duckDb,targetLufs,truePeakDb}`.
- `transcripts{assetId:{source, segments[{start,end,text,words?}]}}` in source time.

## Rules

- Changes are [operations](../engine/ops.mjs), listed with their shapes in [REST_API.md](REST_API.md#operations). `propose` shows them; `apply` makes a new revision. Nothing edits a revision or a source file.
- Approval is a person's act on one content hash and its outputs (shapes, size, frame rate). A final render needs an approved preview of each requested shape, an approved storyboard when there is one, and no continuity errors. Approvals recorded without outputs no longer allow a final render. Publishing stays outside the engine.
- Errors are `EngineError` with a stable `code`.
- Rendering only produces the formats asked for.

## Module contracts

| Module | Exports |
| --- | --- |
| `engine/media/probe.mjs` | `probe(file)` → `{kind,width?,height?,duration?,fps?,hasAudio?}`; throws `EngineError('BAD_MEDIA')` |
| `engine/render/index.mjs` | `render({projectDir,doc,formats,quality,outDir,signal,onProgress})` → `[{name,kind,format?,bytes,sha256}]`, files written in `outDir` |
| `engine/brain/index.mjs` | `planRequest({project,request,provider?,router?,policy?,context?})` → `{ops,questions,explanation,provider}`; never applies |
| `engine/assets/index.mjs` | `checkRights(rights,intent)`, `searchAssets(query,options)`, `creditsFor(doc)` |
| `engine/audio/index.mjs` | `voiceCapabilities(backend)`, `planMix(doc)`, `proposeCuts(segments,options)` |

Renders are mixed by FFmpeg from `planMix` ([one mixer](AUDIO.md#one-mixer)); previews in a player still use the gains in `src/timeline/audio.ts`. Keep the two rules in step.
