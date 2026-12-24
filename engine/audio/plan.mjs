// The whole soundtrack as data on the edited timeline, in absolute seconds, so looping music ducks under
// speech wherever it falls. A renderer applies the plan; trackGain() is the reference for its curve.
//
// Two rule sets. A project with neither extra tracks nor clean-up keeps the levels of the composition that used to
// mix it (`composition`, src/timeline/audio.ts); tracks and clean-up were only ever mixed by the rules in `tracks`.
import {isRamped, rampPieces} from '../ramp.mjs';
import {narrationTimes, speechIntervals, ATTACK as SCREEN_ATTACK, RELEASE as SCREEN_RELEASE} from '../speech-times.mjs';
import {curveGain} from './curves.mjs';
import {captionCues, sceneTimes, totalSeconds} from '../timing.mjs';

// The same ramps as the episode renderer's 10 and 14 frames at 30 fps.
const ATTACK = 0.33, RELEASE = 0.47;
// Long enough to hide the click where a recording was cut, short enough not to soften a word.
export const CUT_FADE = 0.015;
const round = (t) => Math.round(t * 1000) / 1000;

const merge = (spans, bridge = ATTACK + RELEASE) => {
  const out = [];
  for (const [a, b] of spans.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    // A gap too short to come back up in stays ducked.
    if (last && a - last[1] <= bridge) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
};

export const mixRules = (doc) => (doc.audio.tracks?.length || Object.keys(doc.audio.mix?.processing ?? {}).length ? 'tracks' : 'composition');

export const planMix = (doc, {rules = mixRules(doc)} = {}) => {
  const composition = rules === 'composition';
  const duration = totalSeconds(doc);
  const {duckDb = -12, targetLufs = -16, truePeakDb = -1} = doc.audio.mix ?? {};
  const assets = new Map(doc.assets.map((a) => [a.id, a]));
  const warnings = [], tracks = [], narrated = [];
  const speaks = doc.brief.narration?.mode === 'tts';

  for (const {scene, start, end} of sceneTimes(doc)) {
    let next = start;
    for (const [i, line] of (scene.narration ?? []).entries()) {
      const at = line.at !== undefined ? start + line.at : next;
      const length = line.seconds ?? assets.get(line.assetId)?.duration ?? Math.max(1, line.text.length / 15);
      const following = composition ? scene.narration[i + 1]?.at : undefined;
      next = Math.min(following === undefined ? end : start + following, at + length) + (line.pauseAfter ?? 0);
      // A line with no recording in a captions-only or original-voice project makes no sound.
      if ((!line.assetId && !(speaks && line.text.trim())) || line.muted || line.volume === 0) continue;
      if (!line.seconds && !assets.get(line.assetId)?.duration) warnings.push(`line "${line.id}" has no measured length yet; its timing is an estimate`);
      // The composition let a recording play past its scene.
      const span = [round(at), round(Math.min(composition ? duration : end, at + length))];
      narrated.push(span);
      tracks.push({kind: 'narration', id: line.id, assetId: line.assetId ?? null, start: span[0], end: span[1], in: line.in ?? 0, gainDb: round(20 * Math.log10(line.volume ?? 1)), fadeIn: line.in ? CUT_FADE : 0, fadeOut: line.out === undefined ? 0 : CUT_FADE, loop: false, duck: false});
    }
  }

  // Speech in supplied footage, from its transcript mapped onto the edit.
  const spoken = captionCues({...doc, timeline: {...doc.timeline, scenes: doc.timeline.scenes.map((s) => ({...s, narration: []}))}}).map((c) => [c.start, c.end]);

  // An audio crossfade, by the renderer's rule (src/timeline/audio.ts): in whole frames, equal power, the outgoing
  // clip playing on past its cut with the source that follows it.
  const fps = doc.timeline.fps ?? 30;
  const placed = sceneTimes(doc).map((s) => ({...s, frames: Math.round(s.end * fps) - Math.round(s.start * fps)}));
  const fades = placed.map(({scene, frames}, i) => (i && scene.transitionIn?.type === 'crossfade' && scene.transitionIn.audio !== false
    ? Math.max(0, Math.min(Math.round((scene.transitionIn.seconds ?? 0.4) * fps), frames, placed[i - 1].frames)) / fps : 0));

  for (const [i, {scene, start, end}] of placed.entries()) {
    for (const layer of scene.layers ?? []) {
      const asset = assets.get(layer.assetId);
      // Unknown counts as sound, as in the composition: a silent file then fails the mix rather than a sound being dropped.
      if (layer.type !== 'video' || !asset || asset.hasAudio === false || layer.muted || layer.volume === 0 || layer.freezeAt !== undefined) continue;
      const from = start + (layer.at ?? 0);
      // Like the picture, a clip's sound ends with its scene, whatever length the layer asks for.
      const to = Math.min(end, from + (layer.duration ?? Infinity));
      if (to <= from) continue;
      const hasTranscript = !!doc.transcripts?.[asset.id]?.segments?.length;
      if (!hasTranscript) {
        // The clip may be someone talking. In an original-voice project keep the music down for all of it.
        if (doc.brief.narration?.mode === 'original') spoken.push([from, to]);
        warnings.push(`clip "${layer.id}" has sound but no transcript, so speech in it cannot be located`);
      }
      const riseIn = layer.at ? 0 : fades[i];
      const tailOut = to >= end - 0.5 / fps ? fades[i + 1] ?? 0 : 0;
      const made = {
        ...(riseIn ? {riseIn: round(riseIn)} : {}), ...(tailOut ? {tailOut: round(tailOut)} : {}),
        kind: 'source', id: layer.id, assetId: asset.id, start: round(from), end: round(to + tailOut), in: layer.in ?? 0, speed: layer.speed ?? 1,
        gainDb: round(20 * Math.log10(layer.volume ?? 1)), fadeIn: layer.fadeIn ?? (composition ? 0 : 0.02), fadeOut: layer.fadeOut ?? (composition ? 0 : 0.02), loop: false,
        // An inserted clip's own sound gives way to narration; footage that is the speech does not.
        duck: !(composition ? doc.transcripts?.[asset.id] : hasTranscript) && doc.brief.narration?.mode !== 'original',
      };
      if (!isRamped(layer)) { tracks.push(made); continue; }
      // Pieces of constant speed keep the pitch; only the first and last carry the clip's fades.
      const pieces = rampPieces(layer, Math.round((made.end - made.start) * fps), fps);
      for (const [k, piece] of pieces.entries()) {
        const begin = made.start + piece.from / fps, last = k === pieces.length - 1;
        const {riseIn: rise, tailOut: tail, ...base} = made;
        tracks.push({...base, start: round(begin), end: last ? made.end : round(begin + piece.frames / fps), in: round(piece.in), speed: piece.speed,
          fadeIn: k ? 0 : made.fadeIn, fadeOut: last ? made.fadeOut : 0, ...(k === 0 && rise ? {riseIn: rise} : {}), ...(last && tail ? {tailOut: tail} : {})});
      }
    }
  }

  const add = (item, kind, label, extra) => {
    const start = item.start ?? 0;
    const crop = item.in ?? 0, speed = item.speed ?? 1;
    const length = assets.get(item.assetId)?.duration;
    const loop = !!item.loop;
    const own = item.duration ?? (loop || !length ? duration - start : Math.max(0, length - crop) / speed);
    const end = Math.min(duration, start + own);
    if (start >= duration) { warnings.push(`${label} "${item.id}" starts after the video ends`); return null; }
    const track = {kind, id: item.id, assetId: item.assetId, start: round(start), end: round(end), in: crop, ...(speed === 1 ? {} : {speed}), gainDb: item.gainDb ?? 0, fadeIn: item.fadeIn ?? 0, fadeOut: item.fadeOut ?? 0, loop, ...extra};
    tracks.push(track);
    return track;
  };
  for (const kind of ['music', 'sfx']) {
    for (const item of doc.audio[kind] ?? []) {
      if (item.muted) continue;
      add(item, kind, kind, {duck: kind === 'music'});
    }
  }

  // audio.tracks adds to the lists above. The same file at the same moment is one sound, not two.
  for (const item of doc.audio.tracks ?? []) {
    if (item.muted) continue;
    if (!item.assetId) { warnings.push(`track "${item.id}" has no recording and is silent`); continue; }
    const twin = tracks.find((t) => t.assetId === item.assetId && (item.start === undefined && item.kind === 'voice' ? t.kind === 'narration' : Math.abs(t.start - (item.start ?? 0)) < 0.05));
    if (twin) { warnings.push(`track "${item.id}" repeats "${twin.id}" and is played once`); continue; }
    const duck = item.kind !== 'voice' && (item.duckDb !== undefined ? item.duckDb < 0 : item.kind === 'music' || item.kind === 'ambience');
    const track = add(item, item.kind, 'track', {duck, ...(item.duckDb === undefined ? {} : {duckDb: item.duckDb}), ...(item.stem ? {stem: true} : {})});
    if (track && item.kind === 'voice') { const span = [track.start, track.end]; narrated.push(span); }
  }

  const rounded = (spans) => spans.map(([a, b]) => [round(a), round(b)]);
  const common = {rules, duration, processing: doc.audio.mix?.processing ?? {}, targetLufs, truePeakDb, tracks, warnings};
  if (composition) {
    // Speech is found by the composition's own functions: no gaps bridged, and ducking never turns anything up.
    const lines = narrationTimes(doc).filter((l) => l.line.assetId && !l.line.muted && l.line.volume !== 0).map((l) => [l.start, l.end]);
    // A line still to be recorded will be spoken, so a plan made before recording already makes room for it.
    const unrecorded = tracks.filter((t) => t.kind === 'narration' && !t.assetId).map((t) => [t.start, t.end]);
    return {...common, duckDb: Math.min(0, duckDb), attack: SCREEN_ATTACK, release: SCREEN_RELEASE,
      speech: rounded(merge([...speechIntervals(doc), ...unrecorded], 0)), narration: rounded([...lines, ...unrecorded].sort((a, b) => a[0] - b[0]))};
  }
  return {...common, duckDb, attack: ATTACK, release: RELEASE, speech: rounded(merge([...narrated, ...spoken])), narration: merge(narrated)};
};

const ramp = (x, from, to) => (to <= from ? (x >= to ? 1 : 0) : Math.min(1, Math.max(0, (x - from) / (to - from))));

/** Linear gain of one planned track at absolute time `t`: its own gain, fades and ducking. */
export const trackGain = (plan, track, t) => {
  if (t < track.start || t >= track.end) return 0;
  if (track.curve) return curveGain(track.curve, track.start, t - track.start);
  // A clip's own fades end at its cut; a crossfade tail plays on after it.
  const cut = track.end - (track.tailOut ?? 0);
  let fade = (track.fadeIn ? ramp(t, track.start, track.start + track.fadeIn) : 1) * (track.fadeOut && !(track.tailOut && t > cut) ? 1 - ramp(t, cut - track.fadeOut, cut) : 1);
  if (track.riseIn) fade *= Math.sin((ramp(t, track.start, track.start + track.riseIn) * Math.PI) / 2);
  if (track.tailOut) fade *= Math.cos((ramp(t, cut, track.end) * Math.PI) / 2);
  const spans = track.kind === 'source' ? plan.narration : plan.speech;
  const near = track.duck ? Math.max(0, ...spans.map(([a, b]) => Math.min(ramp(t, a - plan.attack, a), 1 - ramp(t, b, b + plan.release)))) : 0;
  return fade * 10 ** ((track.gainDb + (track.duckDb ?? plan.duckDb) * near) / 20);
};
