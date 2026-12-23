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
| `trimScene` / `duplicateScene` | `sceneId, from?, to?` / `sceneId, newId?, index?` |
| `duplicateLayer` | `sceneId, layerId, newId?, toSceneId?` |
| `updateNarration` | `sceneId, lineId, changes` |
| `updateTranscriptSegment` | `assetId, index, changes` |

A patch is shallow: a given key replaces the whole value and `null` removes it. Assets enter only through import. Example operation files: `$DRISHYAFORGE_HOME/integrations/quickstart/ops/`.
