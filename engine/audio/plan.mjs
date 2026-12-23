// The whole soundtrack as data on the edited timeline, in absolute seconds, so looping music ducks under
// speech wherever it falls. A renderer applies the plan; trackGain() is the reference for its curve.
import {captionCues, sceneTimes, totalSeconds} from '../timing.mjs';

// The same ramps as the episode renderer's 10 and 14 frames at 30 fps.
const ATTACK = 0.33, RELEASE = 0.47;
const round = (t) => Math.round(t * 1000) / 1000;

const merge = (spans) => {
  const out = [];
  for (const [a, b] of spans.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    // A gap too short to come back up in stays ducked.
    if (last && a - last[1] <= ATTACK + RELEASE) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
};

export const planMix = (doc) => {
  const duration = totalSeconds(doc);
  const {duckDb = -12, targetLufs = -16, truePeakDb = -1} = doc.audio.mix ?? {};
  const assets = new Map(doc.assets.map((a) => [a.id, a]));
  const warnings = [], tracks = [], narrated = [];
  const speaks = doc.brief.narration?.mode === 'tts';

  for (const {scene, start, end} of sceneTimes(doc)) {
    let next = start;
    for (const line of scene.narration ?? []) {
      const at = line.at !== undefined ? start + line.at : next;
      const length = line.seconds ?? assets.get(line.assetId)?.duration ?? Math.max(1, line.text.length / 15);
      next = Math.min(end, at + length) + (line.pauseAfter ?? 0);
      // A line with no recording in a captions-only or original-voice project makes no sound.
      if ((!line.assetId && !speaks) || line.muted || line.volume === 0) continue;
      if (!line.seconds && !assets.get(line.assetId)?.duration) warnings.push(`line "${line.id}" has no measured length yet; its timing is an estimate`);
      const span = [round(at), round(Math.min(end, at + length))];
      narrated.push(span);
      tracks.push({kind: 'narration', id: line.id, assetId: line.assetId ?? null, start: span[0], end: span[1], in: 0, gainDb: round(20 * Math.log10(line.volume ?? 1)), fadeIn: 0, fadeOut: 0, loop: false, duck: false});
    }
  }

  // Speech in supplied footage, from its transcript mapped onto the edit.
  const spoken = captionCues({...doc, timeline: {...doc.timeline, scenes: doc.timeline.scenes.map((s) => ({...s, narration: []}))}}).map((c) => [c.start, c.end]);

  for (const {scene, start} of sceneTimes(doc)) {
    for (const layer of scene.layers ?? []) {
      const asset = assets.get(layer.assetId);
      if (layer.type !== 'video' || !asset?.hasAudio || layer.muted || layer.volume === 0 || layer.freezeAt !== undefined) continue;
      const from = start + (layer.at ?? 0);
      const to = from + (layer.duration ?? scene.duration - (layer.at ?? 0));
      const hasTranscript = !!doc.transcripts?.[asset.id]?.segments?.length;
      if (!hasTranscript) {
        // The clip may be someone talking. In an original-voice project keep the music down for all of it.
        if (doc.brief.narration?.mode === 'original') spoken.push([from, to]);
        warnings.push(`clip "${layer.id}" has sound but no transcript, so speech in it cannot be located`);
      }
      tracks.push({
        kind: 'source', id: layer.id, assetId: asset.id, start: round(from), end: round(to), in: layer.in ?? 0, speed: layer.speed ?? 1,
        gainDb: round(20 * Math.log10(layer.volume ?? 1)), fadeIn: layer.fadeIn ?? 0.02, fadeOut: layer.fadeOut ?? 0.02, loop: false,
        // An inserted clip's own sound gives way to narration; footage that is the speech does not.
        duck: !hasTranscript && doc.brief.narration?.mode !== 'original',
      });
    }
  }

  for (const kind of ['music', 'sfx']) {
    for (const item of doc.audio[kind] ?? []) {
      if (item.muted) continue;
      const start = item.start ?? 0;
      const length = assets.get(item.assetId)?.duration;
      const loop = !!item.loop;
      const end = loop || !length ? duration : Math.min(duration, start + length);
      if (start >= duration) { warnings.push(`${kind} "${item.id}" starts after the video ends`); continue; }
      tracks.push({kind, id: item.id, assetId: item.assetId, start: round(start), end: round(end), in: 0, gainDb: item.gainDb ?? 0, fadeIn: item.fadeIn ?? 0, fadeOut: item.fadeOut ?? 0, loop, duck: kind === 'music'});
    }
  }

  const speech = merge([...narrated, ...spoken]).map(([a, b]) => [round(a), round(b)]);
  return {duration, targetLufs, truePeakDb, duckDb, attack: ATTACK, release: RELEASE, speech, narration: merge(narrated), tracks, warnings};
};

const ramp = (x, from, to) => (to <= from ? (x >= to ? 1 : 0) : Math.min(1, Math.max(0, (x - from) / (to - from))));

/** Linear gain of one planned track at absolute time `t`: its own gain, fades and ducking. */
export const trackGain = (plan, track, t) => {
  if (t < track.start || t >= track.end) return 0;
  const fade = Math.min(track.fadeIn ? ramp(t, track.start, track.start + track.fadeIn) : 1, track.fadeOut ? 1 - ramp(t, track.end - track.fadeOut, track.end) : 1);
  const spans = track.kind === 'source' ? plan.narration : plan.speech;
  const near = track.duck ? Math.max(0, ...spans.map(([a, b]) => Math.min(ramp(t, a - plan.attack, a), 1 - ramp(t, b, b + plan.release)))) : 0;
  return fade * 10 ** ((track.gainDb + plan.duckDb * near) / 20);
};
