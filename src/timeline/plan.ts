// Turns a document into frame ranges and self-contained per-scene inputs.
// @ts-ignore plain JavaScript module shared with Node
import {captionCues, sceneTimes} from '../../engine/timing.mjs';
// @ts-ignore plain JavaScript module shared with Node
import {carriedState} from '../../engine/rig-pose.mjs';
// @ts-ignore plain JavaScript module shared with Node
import {stageAssets} from '../../engine/rig-stage.mjs';
// @ts-ignore plain JavaScript module shared with Node
import {legacyAssetIds} from '../../engine/legacy-layer.mjs';
import type {Cue, Doc, Scene} from './types.ts';

const round = (t: number) => Math.round(t * 1000) / 1000;

/** Frame ranges taken from absolute boundaries, so the scenes always add up to the whole video. */
export const sceneFrames = (doc: Doc) => (sceneTimes(doc) as {scene: Scene; start: number; end: number}[]).map(({scene, start, end}) => {
  const from = Math.round(start * doc.timeline.fps);
  return {scene, from, frames: Math.round(end * doc.timeline.fps) - from};
});
export const totalFrames = (doc: Doc) => sceneFrames(doc).reduce((n, s) => n + s.frames, 0);

/** The scene still showing under `sceneId` while it crossfades in, and for how many frames. */
export const crossfadeInto = (doc: Doc, sceneId: string) => {
  const list = sceneFrames(doc);
  const i = list.findIndex((s) => s.scene.id === sceneId);
  if (i < 1 || list[i].scene.transitionIn?.type !== 'crossfade') return undefined;
  const overlap = Math.min(Math.round((list[i].scene.transitionIn!.seconds ?? 0.4) * doc.timeline.fps), list[i].frames, list[i - 1].frames);
  return overlap > 0 ? {scene: list[i - 1].scene, frames: list[i - 1].frames, overlap} : undefined;
};

export const cuesFor = (doc: Doc): Cue[] => (doc.brief.captions?.enabled === false ? [] : captionCues(doc));

/** Asset ids a scene's picture needs. */
export const pictureAssets = (doc: Doc, scene: Scene) => {
  const {logoAssetId, font} = doc.brief.brand ?? {};
  const ids = [...(scene.layers ?? []).flatMap((l) => [l.assetId, ...legacyAssetIds(l)]), ...stageAssets(doc, scene), logoAssetId, font].filter(Boolean) as string[];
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
    .map((c) => ({...c, start: round(Math.max(0, c.start - start)), end: round(Math.min(length, c.end - start))}))
    .filter((c) => c.end > c.start);
  const under = crossfadeInto(doc, sceneId);
  const ids = [...new Set([...pictureAssets(doc, scene), ...(under ? pictureAssets(doc, under.scene) : [])])].sort();
  const carried = (id: string) => {
    const carry = carriedState(doc.timeline.scenes, id);
    return Object.keys(carry.actors).length || Object.keys(carry.props).length ? {carry} : {};
  };
  const scenes = [scene, ...(under ? [under.scene] : [])];
  /** Only who and where these scenes use. Voices and names are left out: they do not change the picture. */
  const refs = new Set(scenes.flatMap((s) => (s.layers ?? []).filter((l) => l.type === 'character').map((l) => l.actorId ?? l.character)));
  const cast = (doc.cast ?? []).filter((m) => refs.has(m.id)).map(({id, rig, palette, wardrobe}) => ({id, rig, palette, wardrobe}));
  const rigIds = new Set([...refs, ...cast.map((m) => m.rig)]);
  const characters = (doc.characters ?? []).filter((r) => rigIds.has(r.id));
  const sets = (doc.sets ?? []).filter((set) => scenes.some((s) => s.setId === set.id));
  /** A scene without anything that only changes its sound. */
  const silent = (s: Scene) => ({
    ...s,
    ...(s.transitionIn ? {transitionIn: (({audio, ...picture}) => picture)(s.transitionIn)} : {}),
    layers: (s.layers ?? []).map(({volume, muted, fadeIn, fadeOut, ...layer}) => layer),
    // The pause places the next line, and with it when a character's mouth moves.
    narration: (s.narration ?? []).map(({id, text, at, seconds, pauseAfter, speakerId}) => ({id, text, at, seconds, pauseAfter, ...(speakerId ? {speakerId} : {})})),
    // What earlier scenes left behind: a slice cannot work it out on its own.
    ...carried(s.id),
  });
  const slice: Doc = {
    // Custom frame sizes go along: the composition takes its width and height from them.
    brief: {style: doc.brief.style, captions: doc.brief.captions, brand: doc.brief.brand ?? {}, ...(doc.brief.progressBar ? {progressBar: doc.brief.progressBar} : {}), ...(doc.brief.export?.sizes ? {export: {sizes: doc.brief.export.sizes}} : {})},
    assets: doc.assets.filter((a) => ids.includes(a.id)).map(({id, kind, file, sha256, width, height}) => ({id, kind, file, sha256, width, height})),
    timeline: {fps: doc.timeline.fps, scenes: [silent(scene)]},
    audio: {},
    ...(cast.length ? {cast} : {}), ...(characters.length ? {characters} : {}), ...(sets.length ? {sets} : {}),
  };
  // A progress bar shows where in the whole video the scene sits, so only then does a slice depend on that.
  const progress = doc.brief.progressBar ? {progress: {from, total: totalFrames(doc)}} : {};
  return {doc: slice, cues, frames, ...progress, ...(under ? {outgoing: {scene: silent(under.scene), frames: under.frames}} : {})};
};
