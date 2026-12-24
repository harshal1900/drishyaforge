// When each line is spoken and where speech falls on the edited timeline. Plain JavaScript because the engine's mixer
// uses it and Node cannot load TypeScript from an installed package; src/timeline/audio.ts passes it on.
import {editedAt, sceneTimes, sourceSpans} from './timing.mjs';

/** Narration lines with their absolute times, placed by the same rule as captionCues so voice and captions agree. */
export const narrationTimes = (doc) => sceneTimes(doc).flatMap(({scene, start, end}) => {
  const lines = scene.narration ?? [];
  let next = start;
  return lines.map((line, i) => {
    const at = line.at !== undefined ? start + line.at : next;
    const length = line.seconds ?? Math.max(1, line.text.length / 15);
    const limit = lines[i + 1]?.at !== undefined ? start + lines[i + 1].at : end;
    next = Math.min(limit, at + length) + (line.pauseAfter ?? 0);
    return {line, sceneId: scene.id, start: at, end: at + length};
  });
});

export const isAudible = (doc, layer) =>
  layer.type === 'video' && !layer.muted && layer.volume !== 0 && layer.freezeAt === undefined && doc.assets.find((a) => a.id === layer.assetId)?.hasAudio !== false;

export const isSilent = (line) => !!line.muted || line.volume === 0;

/** Stretches of the edited timeline where someone speaks, merged and in order. */
export const speechIntervals = (doc) => {
  const found = narrationTimes(doc).filter((n) => n.line.assetId && !isSilent(n.line)).map((n) => [n.start, n.end]);
  const layers = new Map(doc.timeline.scenes.flatMap((s) => (s.layers ?? []).map((l) => [l.id, l])));
  for (const asset of doc.assets.filter((a) => a.kind === 'video')) {
    const transcript = doc.transcripts?.[asset.id];
    for (const span of sourceSpans(doc, asset.id)) {
      if (!isAudible(doc, layers.get(span.layerId))) continue;
      const at = (t) => editedAt(span, t);
      // Without a transcript, original-voice footage is assumed to be speech from end to end.
      if (!transcript) { if (doc.brief.narration?.mode === 'original') found.push([at(span.from), at(span.to)]); continue; }
      for (const s of transcript.segments) {
        const from = Math.max(s.start, span.from), to = Math.min(s.end, span.to);
        if (to > from) found.push([at(from), at(to)]);
      }
    }
  }
  return found.sort((a, b) => a[0] - b[0]).reduce((merged, [a, b]) => {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
    return merged;
  }, []);
};

export const ATTACK = 0.3, RELEASE = 0.5;
