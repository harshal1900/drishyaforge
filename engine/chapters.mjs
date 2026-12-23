// Chapters and a continuity listing, read from the document: where each scene starts, and what recurs across
// them. It reports what the timeline holds; it does not check the story.
import {sceneTimes, totalSeconds} from './timing.mjs';

const unique = (list) => [...new Set(list.filter(Boolean))];

export const chapterManifest = (doc) => {
  const seen = new Map();
  const chapters = sceneTimes(doc).map(({scene, start, end}, i) => {
    const layers = scene.layers ?? [];
    const assets = unique(layers.map((l) => l.assetId));
    const characters = unique(layers.filter((l) => l.type === 'character').map((l) => l.character));
    const voices = unique((scene.narration ?? []).map((n) => n.voice ?? doc.brief.narration?.voice));
    for (const [kind, ids] of [['asset', assets], ['character', characters], ['voice', voices]]) {
      for (const id of ids) seen.set(`${kind}\0${id}`, {kind, id, scenes: [...(seen.get(`${kind}\0${id}`)?.scenes ?? []), scene.id]});
    }
    const heading = layers.find((l) => ['title', 'kinetic'].includes(l.type) && l.text)?.text;
    return {sceneId: scene.id, title: String(heading ?? `Scene ${i + 1}`).replace(/\s+/g, ' ').trim().slice(0, 100), start, end, transition: scene.transitionIn?.type ?? 'cut', assets, characters, voices};
  });
  return {schemaVersion: 1, seconds: totalSeconds(doc), chapters, continuity: {style: doc.brief.style, language: doc.brief.language, brand: doc.brief.brand ?? {}, recurring: [...seen.values()]}};
};
