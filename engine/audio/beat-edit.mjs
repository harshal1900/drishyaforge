// Edits proposed from a music track's beats: cuts moved onto nearby beats, and a chosen beat placed at a chosen
// moment. They come back as ordinary operations, already checked against the document; nothing is applied.
import {narrationLayout} from '../narration-layout.mjs';
import {applyOps} from '../ops.mjs';
import {EngineError} from '../schema.mjs';
import {sceneTimes, sourceRange, totalSeconds} from '../timing.mjs';

const round = (t) => Math.round(t * 1000) / 1000;
const bad = (message) => new EngineError('BAD_REQUEST', message);

const findMusic = (doc, id) => {
  for (const [track, list] of [['music', doc.audio.music], ['sfx', doc.audio.sfx], ['tracks', doc.audio.tracks ?? []]]) {
    const item = list.find((t) => t.id === id);
    if (item) return {track, item};
  }
  throw bad(`no sound "${id}"`);
};

/** `beats` are seconds in the file. Where each one plays on the video's clock, with crop, speed and looping. */
export const timelineBeats = (doc, trackId, beats) => {
  const {item} = findMusic(doc, trackId);
  const length = doc.assets.find((a) => a.id === item.assetId)?.duration;
  const total = totalSeconds(doc), start = item.start ?? 0, speed = item.speed ?? 1, crop = item.in ?? 0;
  const end = Math.min(total, item.duration !== undefined ? start + item.duration : item.loop || !length ? total : start + Math.max(0, length - crop) / speed);
  const passes = item.loop && length ? Math.ceil(((end - start) * speed + crop) / length) : 1;
  const out = [];
  for (let k = 0; k < passes; k++) {
    for (const beat of beats) {
      const t = start + (beat + k * (length ?? 0) - crop) / speed;
      if (t >= start - 1e-9 && t < end) out.push(round(t));
    }
  }
  return out.sort((a, b) => a - b);
};

const nearest = (times, t) => times.reduce((best, x) => (best === undefined || Math.abs(x - t) < Math.abs(best - t) ? x : best), undefined);

/** Why a scene cannot last `duration` seconds, or null. */
const blocks = (doc, scene, duration, assets) => {
  const spoken = narrationLayout(scene, assets).at(-1);
  if (spoken && spoken.end + (spoken.line.pauseAfter ?? 0) > duration + 0.001) return 'the narration needs the time';
  if ((scene.actions ?? []).some((a) => (a.at ?? 0) > duration)) return 'an action would never happen';
  for (const layer of scene.layers ?? []) {
    if ((layer.at ?? 0) >= duration - 0.05) return `"${layer.id}" would never appear`;
    if (layer.type !== 'video' || layer.freezeAt !== undefined || layer.duration !== undefined) continue;
    const {from, to} = sourceRange({...scene, duration}, layer);
    const length = assets.get(layer.assetId)?.duration;
    if (length && to > length + 0.001 && duration > scene.duration) return `"${layer.id}" has no more source to play`;
    const words = (doc.transcripts?.[layer.assetId]?.segments ?? []).flatMap((s) => (s.words?.length ? s.words : [s]));
    const was = sourceRange(scene, layer).to;
    if (duration < scene.duration && words.some((w) => w.end > to + 0.001 && w.start < was - 0.001 && w.end > from)) return `"${layer.id}" would lose spoken words`;
  }
  return null;
};

/**
 * Moves scene changes onto the track's beats by at most `maxShift` seconds, keeping at least `minGap` between
 * moved cuts so the rhythm is not forced onto every one. `beats` is detectBeats()'s result; an unsteady pulse
 * (`confidence` under `minConfidence`) gives no edits. Returns {ops, moves, skipped, notes}.
 */
export const proposeBeatEdits = (doc, {trackId, beats, maxShift = 0.25, minGap = 2, minConfidence = 0.3} = {}) => {
  if (!(maxShift > 0 && maxShift <= 1)) throw bad('maxShift is from 0 to 1 second');
  if (!Array.isArray(beats?.beats)) throw bad('give the beats found in the track');
  const notes = [], ops = [], moves = [], skipped = [];
  if ((beats.confidence ?? 0) < minConfidence) return {ops, moves, skipped, notes: ['the track has no steady enough pulse to cut to']};
  const times = timelineBeats(doc, trackId, beats.beats);
  const fps = doc.timeline.fps ?? 30;
  const frame = (t) => Math.round(t * fps) / fps;
  const assets = new Map(doc.assets.map((a) => [a.id, a]));
  const scenes = sceneTimes(doc);
  let start = 0, last = -Infinity;
  // The video's own end is left where it is.
  for (const [i, {scene}] of scenes.entries()) {
    const cut = start + scene.duration;
    let duration = scene.duration;
    const beat = i < scenes.length - 1 ? nearest(times, cut) : undefined;
    const shift = beat === undefined ? 0 : frame(beat) - cut;
    if (Math.abs(shift) >= 0.5 / fps && Math.abs(shift) <= maxShift && cut + shift - last >= minGap) {
      const moved = round(frame(scene.duration + shift));
      const reason = moved < 0.1 ? 'the scene is too short' : blocks(doc, scene, moved, assets);
      if (reason) skipped.push({sceneId: scene.id, reason});
      else {
        duration = moved;
        ops.push({op: 'updateScene', sceneId: scene.id, changes: {duration}});
        moves.push({sceneId: scene.id, from: round(cut), to: round(start + duration), beat});
        last = start + duration;
      }
    }
    start = round(start + duration);
  }
  if (ops.length) {
    applyOps(doc, ops);
    if (doc.audio.sfx.length || doc.audio.tracks?.some((t) => t.kind !== 'music' && t.start)) notes.push('sounds placed at fixed times do not move with the cuts; check them');
  }
  return {ops, moves, skipped, notes};
};

/**
 * Places second `cueSeconds` of a music or effect file at `atSeconds`, or at the start of `sceneId`. With
 * `beats` the cue is first moved to the nearest beat. A cue later than the moment crops the start of the file.
 */
export const cueMusic = (doc, {trackId, cueSeconds = 0, atSeconds, sceneId, beats} = {}) => {
  const {track, item} = findMusic(doc, trackId);
  const at = atSeconds ?? sceneTimes(doc).find((s) => s.scene.id === sceneId)?.start;
  if (!(at >= 0 && at < totalSeconds(doc))) throw bad('give atSeconds or a sceneId inside the video');
  if (!(cueSeconds >= 0)) throw bad('cueSeconds is a time in the file');
  const cue = beats?.beats?.length ? nearest(beats.beats, cueSeconds) : cueSeconds;
  const speed = item.speed ?? 1, crop = item.in ?? 0;
  const lead = (cue - crop) / speed;
  const changes = lead <= at ? {start: round(at - lead)} : {start: 0, in: round(cue - at * speed)};
  // A negative lead means the cue was cropped away; the crop is moved back to it.
  if (lead < 0) Object.assign(changes, {start: round(at), in: round(cue)});
  const ops = [track === 'tracks' ? {op: 'updateTrack', trackId, changes} : {op: 'updateAudio', track, id: trackId, changes}];
  applyOps(doc, ops);
  return {ops, cueSeconds: cue, atSeconds: round(at)};
};
