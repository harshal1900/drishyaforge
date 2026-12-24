// Every gain in a timeline video, as a function of time on the edited timeline. No React here.
import {ATTACK, isAudible, narrationTimes, RELEASE, speechIntervals} from '../../engine/speech-times.mjs';
// @ts-ignore plain JavaScript module shared with Node
import {isRamped, rampPieces} from '../../engine/ramp.mjs';
import {crossfadeInto, sceneFrames} from './plan.ts';
import type {AudioItem, Doc} from './types.ts';

export {ATTACK, isAudible, isSilent, narrationTimes, RELEASE, speechIntervals} from '../../engine/speech-times.mjs';

export const dbToGain = (db: number) => 10 ** (db / 20);
const ramp = (x: number, from: number, to: number) => (to <= from ? (x >= to ? 1 : 0) : Math.min(1, Math.max(0, (x - from) / (to - from))));

/** A clip's own fade, `t` seconds into a slot of `length` seconds. */
export const fadeGain = (t: number, length: number, fadeIn = 0, fadeOut = 0) =>
  (fadeIn ? ramp(t, 0, fadeIn) : 1) * (fadeOut ? 1 - ramp(t, length - fadeOut, length) : 1);

/**
 * The frames of a line that plays part of a recording. The end comes from the line's end, not from its length
 * rounded on its own, and the source position is counted from the same frame, so the two halves of a divided line
 * meet without a doubled or missing frame.
 */
export const partFrames = (line: {in?: number}, start: number, end: number, fps: number) => {
  const from = Math.round(start * fps);
  return {from, frames: Math.max(1, Math.round(end * fps) - from), trimBefore: Math.max(0, Math.round((line.in ?? 0) * fps + (from - start * fps)))};
};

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
