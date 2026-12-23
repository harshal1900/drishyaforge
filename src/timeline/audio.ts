// Every gain in a timeline video, as a function of time on the edited timeline. No React here.
// @ts-ignore plain JavaScript module shared with Node
import {editedAt, sceneTimes, sourceSpans} from '../../engine/timing.mjs';
// @ts-ignore plain JavaScript module shared with Node
import {isRamped, rampPieces} from '../../engine/ramp.mjs';
import {crossfadeInto, sceneFrames} from './plan.ts';
import type {AudioItem, Doc, Layer, NarrationLine, Scene} from './types.ts';

export const dbToGain = (db: number) => 10 ** (db / 20);
const ramp = (x: number, from: number, to: number) => (to <= from ? (x >= to ? 1 : 0) : Math.min(1, Math.max(0, (x - from) / (to - from))));

type Timed = {scene: Scene; start: number; end: number};
/** Narration lines with their absolute times, placed by the same rule as captionCues so voice and captions agree. */
export const narrationTimes = (doc: Doc) => (sceneTimes(doc) as Timed[]).flatMap(({scene, start, end}) => {
  const lines = scene.narration ?? [];
  let next = start;
  return lines.map((line: NarrationLine, i) => {
    const at = line.at !== undefined ? start + line.at : next;
    const length = line.seconds ?? Math.max(1, line.text.length / 15);
    const limit = lines[i + 1]?.at !== undefined ? start + lines[i + 1].at! : end;
    next = Math.min(limit, at + length) + (line.pauseAfter ?? 0);
    return {line, sceneId: scene.id, start: at, end: at + length};
  });
});

export const isAudible = (doc: Doc, layer: Layer) =>
  layer.type === 'video' && !layer.muted && layer.volume !== 0 && layer.freezeAt === undefined && doc.assets.find((a) => a.id === layer.assetId)?.hasAudio !== false;

export const isSilent = (line: NarrationLine) => !!line.muted || line.volume === 0;

/** A clip's own fade, `t` seconds into a slot of `length` seconds. */
export const fadeGain = (t: number, length: number, fadeIn = 0, fadeOut = 0) =>
  (fadeIn ? ramp(t, 0, fadeIn) : 1) * (fadeOut ? 1 - ramp(t, length - fadeOut, length) : 1);

/**
 * Every clip sound as a stretch of frames with its own gain (before ducking). In an audio crossfade the outgoing
 * clip plays on past its cut, using the source that follows it, while the incoming one rises (equal power).
 */
export const clipAudio = (doc: Doc) => {
  const fps = doc.timeline.fps;
  const scenes = sceneFrames(doc);
  const fadeOf = (sceneId: string) => {
    const under = crossfadeInto(doc, sceneId);
    return under && scenes.find((s) => s.scene.id === sceneId)!.scene.transitionIn!.audio !== false ? under.overlap : 0;
  };
  return scenes.flatMap(({scene, from, frames}, i) => {
    const rise = fadeOf(scene.id);
    const fall = scenes[i + 1] ? fadeOf(scenes[i + 1].scene.id) : 0;
    return (scene.layers ?? []).filter((l) => isAudible(doc, l)).flatMap((layer) => {
      const at = Math.round((layer.at ?? 0) * fps);
      const slot = Math.min(frames - at, layer.duration === undefined ? frames - at : Math.round(layer.duration * fps));
      if (slot <= 0) return [];
      const tail = at + slot >= frames ? fall : 0;
      const level = layer.volume ?? 1;
      const gain = (f: number) => level * fadeGain(f / fps, slot / fps, layer.fadeIn, layer.fadeOut)
        * (rise && at === 0 && f < rise ? Math.sin((f / rise) * (Math.PI / 2)) : 1)
        * (tail && f > slot ? Math.cos(Math.min(1, (f - slot) / tail) * (Math.PI / 2)) : 1);
      if (!isRamped(layer)) return [{layer, from: from + at, frames: slot + tail, gain}];
      // A ramped clip sounds as pieces of constant speed, so its pitch is kept; the gain curve runs on across them.
      return (rampPieces(layer, slot + tail, fps) as {from: number; frames: number; in: number; speed: number}[])
        .map((p) => ({layer: {...layer, in: p.in, speed: p.speed}, from: from + at + p.from, frames: p.frames, gain: (f: number) => gain(f + p.from)}));
    });
  });
};

/** Stretches of the edited timeline where someone speaks, merged and in order. */
export const speechIntervals = (doc: Doc): [number, number][] => {
  const found: [number, number][] = narrationTimes(doc).filter((n) => n.line.assetId && !isSilent(n.line)).map((n) => [n.start, n.end]);
  const layers = new Map(doc.timeline.scenes.flatMap((s) => (s.layers ?? []).map((l) => [l.id, l] as const)));
  for (const asset of doc.assets.filter((a) => a.kind === 'video')) {
    const transcript = doc.transcripts?.[asset.id];
    for (const span of sourceSpans(doc, asset.id) as {layerId: string; from: number; to: number}[]) {
      if (!isAudible(doc, layers.get(span.layerId)!)) continue;
      const at = (t: number): number => editedAt(span, t);
      // Without a transcript, original-voice footage is assumed to be speech from end to end.
      if (!transcript) { if (doc.brief.narration?.mode === 'original') found.push([at(span.from), at(span.to)]); continue; }
      for (const s of transcript.segments) {
        const from = Math.max(s.start, span.from), to = Math.min(s.end, span.to);
        if (to > from) found.push([at(from), at(to)]);
      }
    }
  }
  return found.sort((a, b) => a[0] - b[0]).reduce<[number, number][]>((merged, [a, b]) => {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
    return merged;
  }, []);
};

export const ATTACK = 0.3, RELEASE = 0.5;
/** 1 away from speech, `duckDb` quieter during it, with short ramps either side. */
export const duckGain = (t: number, speech: [number, number][], duckDb: number) => {
  let near = 0;
  for (const [a, b] of speech) near = Math.max(near, Math.min(ramp(t, a - ATTACK, a), 1 - ramp(t, b, b + RELEASE)));
  return dbToGain(Math.min(0, duckDb) * near);
};

/** When a music or effect item stops: the end of the video, or of its file if it does not loop. */
export const itemEnd = (item: AudioItem, assetSeconds: number | undefined, total: number) =>
  (item.loop || !assetSeconds ? total : Math.min(total, (item.start ?? 0) + assetSeconds));

/** Gain of a music or effect item at absolute time `t`. A loop does not restart the fades or the ducking. */
export const itemGain = (t: number, item: AudioItem, end: number) => {
  const start = item.start ?? 0;
  if (item.muted || t < start || t > end) return 0;
  const fadeIn = item.fadeIn ? ramp(t, start, start + item.fadeIn) : 1;
  const fadeOut = item.fadeOut ? 1 - ramp(t, end - item.fadeOut, end) : 1;
  return dbToGain(item.gainDb ?? 0) * fadeIn * fadeOut;
};
export const musicGain = (t: number, item: AudioItem, end: number, speech: [number, number][], duckDb: number) =>
  itemGain(t, item, end) * duckGain(t, speech, duckDb);
