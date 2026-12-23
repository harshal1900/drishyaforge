// Turns a document into frame ranges and self-contained per-scene inputs.
// @ts-ignore plain JavaScript module shared with Node
import {captionCues, sceneTimes} from '../../engine/timing.mjs';
import type {Cue, Doc, Scene} from './types.ts';

const round = (t: number) => Math.round(t * 1000) / 1000;

/** Frame ranges taken from absolute boundaries, so the scenes always add up to the whole video. */
export const sceneFrames = (doc: Doc) => (sceneTimes(doc) as {scene: Scene; start: number; end: number}[]).map(({scene, start, end}) => {
  const from = Math.round(start * doc.timeline.fps);
  return {scene, from, frames: Math.round(end * doc.timeline.fps) - from};
});
export const totalFrames = (doc: Doc) => sceneFrames(doc).reduce((n, s) => n + s.frames, 0);

export const cuesFor = (doc: Doc): Cue[] => (doc.brief.captions?.enabled === false ? [] : captionCues(doc));

/** Asset ids a scene's picture needs. */
export const pictureAssets = (doc: Doc, scene: Scene) => {
  const {logoAssetId, font} = doc.brief.brand ?? {};
  const ids = [...(scene.layers ?? []).map((l) => l.assetId), logoAssetId, font].filter(Boolean) as string[];
  return [...new Set(ids)].filter((id) => doc.assets.some((a) => a.id === id)).sort();
};

/**
 * Everything one scene's picture depends on and nothing else: sound settings and other scenes are left out, so an
 * edit elsewhere does not change it. The renderer draws from this and the cache key is a hash of it.
 */
export const sliceScene = (doc: Doc, sceneId: string) => {
  const entry = sceneFrames(doc).find((s) => s.scene.id === sceneId);
  if (!entry) throw new Error(`No scene ${sceneId}`);
  const {scene, from, frames} = entry;
  const start = from / doc.timeline.fps, length = frames / doc.timeline.fps;
  const cues = cuesFor(doc).filter((c) => c.end > start && c.start < start + length)
    .map((c) => ({text: c.text, start: round(Math.max(0, c.start - start)), end: round(Math.min(length, c.end - start))}))
    .filter((c) => c.end > c.start);
  const ids = pictureAssets(doc, scene);
  const slice: Doc = {
    brief: {style: doc.brief.style, captions: doc.brief.captions, brand: doc.brief.brand ?? {}},
    assets: doc.assets.filter((a) => ids.includes(a.id)).map(({id, kind, file, sha256, width, height}) => ({id, kind, file, sha256, width, height})),
    timeline: {fps: doc.timeline.fps, scenes: [{
      ...scene,
      layers: (scene.layers ?? []).map(({volume, muted, fadeIn, fadeOut, ...layer}) => layer),
      narration: (scene.narration ?? []).map(({id, text, at, seconds}) => ({id, text, at, seconds})),
    }]},
    audio: {},
  };
  return {doc: slice, cues, frames};
};
