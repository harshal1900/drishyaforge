# Data contract

Full field list: `$DRISHYAFORGE_HOME/docs/ARCHITECTURE.md`; the checks are in `$DRISHYAFORGE_HOME/engine/schema.mjs`. `schemaVersion` is 1. Times are seconds; boxes are fractions 0 to 1.

A project holds a `brief`, imported `assets`, a `timeline` of scenes (each with `layers`, back to front, and `narration` lines), `audio` (music, effects, mix) and `transcripts` in source time. Ids are unique, up to 64 letters, digits, `-` or `_`.

You never write the document. You send operations; all apply or none do.

| Operation | Arguments |
| --- | --- |
| `updateBrief` | `changes` |
| `addScene` / `removeScene` / `moveScene` | `scene, index?` / `sceneId` / `sceneId, index` |
| `updateScene` / `splitScene` | `sceneId, changes` / `sceneId, at, newId?` |
| `cutSourceRanges` | `sceneId, layerId, ranges[{from,to}]` in source seconds |
| `addLayer` / `updateLayer` | `sceneId, layer, index?` / `sceneId, layerId, changes` |
| `removeLayer` / `moveLayer` | `sceneId, layerId` / `sceneId, layerId, index` |
| `setNarration` | `sceneId, lines[]` |
| `addAudio` / `updateAudio` / `removeAudio` | `track, item` / `track, id, changes` / `track, id` |
| `updateMix` | `changes` |
| `setTranscript` | `assetId, segments[{start,end,text}], source?` |
| `trimScene` / `duplicateScene` / `duplicateLayer` | `sceneId, from?, to?, allowRemoval?` (needed if narration would be lost) / `sceneId, newId?, index?` / `sceneId, layerId, newId?, toSceneId?` |
| `updateNarration` / `updateTranscriptSegment` | `sceneId, lineId, changes` / `assetId, index, changes` |
| `setTransform` | `sceneId, layerId, format?, box?, crop?, focus?, scale?, rotation?, opacity?, fit?` |
| `setTextStyle` / `setCaptionStyle` | `sceneId, layerId, style` / `changes` |
| `setAnimation` / `setZoom` / `freezeFrame` | `sceneId, layerId, enter?, exit?` / `sceneId, layerId, keys` / `sceneId, layerId, at` |
| `setTransition` / `setExport` | `sceneId, type?, seconds?, audio?` / `resolution?, fps?, sizes?, stems?` |
| `speedRamp` | `sceneId, from?, to, steps?`; continuous unless `steps` is given |
| `setWardrobe` | `sceneId`, `castId`, `name` (an outfit of the member's rig, or null for the usual one) |
| `setCast` / `setCharacters` / `setSets` | `cast` / `characters` (rigs) / `sets`; each replaces the whole list |
| `setStoryboard` / `setResearch` | `storyboard` / `research{sources,claims}`; each replaces the whole value |
| `setContinuity` | `continuity{cast,wardrobe,sets,terms,chapters}`; replaces the whole value |
| `addTrack` / `updateTrack` / `removeTrack` | `track{id,kind,assetId,...}` / `trackId, changes` / `trackId`; kinds `voice`, `music`, `ambience`, `sfx` |
| `setBeats` | `assetId, beats{bpm,confidence,beats}`; beat markers in seconds of the file, `null` removes them |

A video layer's `ramp` (`[{t,speed}]`, set with `updateLayer`, without `speed`) changes speed smoothly; sound keeps its pitch. A layer also takes `grading{contrast,brightness,saturation,temperature}` (-2 to 2, 0 is unchanged), `blend{mode}` (normal, screen, multiply, overlay, lighten, darken) and `mask` (circle, rounded, rect, ellipse, or `{type: rect|ellipse|polygon|feather, box?, points?, feather?}` in fractions of the layer's box). A LUT is applied to the media with asset derive type `lut` (`options.cube` is the .cube text, 1D or 3D; optional `strength`). Derive type `stabilize` makes a copy corrected for shake and rotation; then point the layer at the new asset. `framing_propose` writes a video layer's `focusTrack` (reframing around a supplied subject box) or `stabilize` (from supplied or measured camera motion). LUTs, `stabilize` and measured motion need the person's full ffmpeg (`DRISHYAFORGE_FFMPEG`) and are refused without it.

Field rules for these are in `$DRISHYAFORGE_HOME/docs/REST_API.md`.

A scene's `wardrobe{castId: outfit}` overrides the cast's outfit for that scene. A rig outfit is palette colours, or `{palette?, parts{partId: {shapes? | sprite? | hidden?}}}`; joints and anchors never change. A change of clothes between two scenes in one set warns unless the continuity `wardrobe` names the scene.

Continuity entries: `cast{id,name?,voiceId?,rig?,wardrobe?}`, `wardrobe{castId,name,sceneIds?}`, `sets{id,name?,sceneIds?}`, `terms{term,avoid[]}`, `chapters{title,sceneIds}`. Check with `continuity_check` (CLI `continuity`); errors block a final render.

A patch is shallow: a given key replaces the whole value and `null` removes it. Assets enter only through import. Example operation files: `$DRISHYAFORGE_HOME/integrations/quickstart/ops/`.
