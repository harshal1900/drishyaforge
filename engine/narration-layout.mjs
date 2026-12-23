// Lays scenes out around the narration as it was actually recorded. Speech is never cut to fit: a scene that is
// too short is lengthened in a copy, and a hard length that cannot be kept gets a retiming proposal instead.
import {sceneTimes, sourceRange, totalSeconds} from './timing.mjs';

const round = (t) => Math.round(t * 1000) / 1000;
/** Fastest reading a proposal suggests; beyond this it asks for shorter wording. */
const MAX_SPEEDUP = 1.15;

/** Lines with their scene times. `measured` is false when the length is only estimated from the text. */
export const narrationLayout = (scene, assets = new Map()) => {
  let next = 0, spokenTo = 0;
  return (scene.narration ?? []).map((line) => {
    const known = line.seconds ?? assets.get(line.assetId)?.duration;
    const seconds = known ?? Math.max(1, line.text.length / 15);
    const asked = line.at ?? next;
    // Two recordings never talk over each other: a start time that is too early is pushed back.
    const start = known !== undefined && asked < spokenTo - 0.001 ? spokenTo : asked;
    const end = start + seconds;
    if (known !== undefined) spokenTo = end;
    next = end + (line.pauseAfter ?? 0);
    return {line, start: round(start), end: round(end), seconds: round(seconds), measured: known !== undefined, moved: start !== asked};
  });
};

const retiming = (scenes, assets, total, target) => {
  const rows = scenes.map((scene) => {
    const laid = narrationLayout(scene, assets);
    return {sceneId: scene.id, seconds: scene.duration, speechSeconds: round(laid.reduce((n, l) => n + l.seconds, 0)),
      pauseSeconds: round(laid.reduce((n, l) => n + (l.line.pauseAfter ?? 0), 0)), characters: laid.reduce((n, l) => n + l.line.text.length, 0)};
  });
  const speech = rows.reduce((n, r) => n + r.speechSeconds, 0), pauses = rows.reduce((n, r) => n + r.pauseSeconds, 0);
  const over = round(total - target);
  const afterPauses = Math.max(0, over - pauses);
  const speed = speech > afterPauses ? round(speech / (speech - afterPauses)) : null;
  return {
    targetSeconds: target, totalSeconds: total, overBySeconds: over, speechSeconds: round(speech), pauseSeconds: round(pauses),
    // What would have to change; none of it is applied.
    removePauseSeconds: round(Math.min(over, pauses)),
    speedFactor: afterPauses === 0 ? 1 : speed,
    cutCharacters: speed !== null && speed <= MAX_SPEEDUP ? 0 : Math.ceil((rows.reduce((n, r) => n + r.characters, 0) * afterPauses) / (speech || 1)),
    scenes: rows.filter((r) => r.speechSeconds > 0),
  };
};

/**
 * A copy of the document whose scenes are long enough for their recorded lines and pauses, with `seconds` and
 * pushed-back start times filled in. Scenes are never shortened. Returns {doc, warnings, proposal}.
 */
export const layoutNarration = (doc, {hardTargetSeconds = doc.brief.narration?.hardTargetSeconds} = {}) => {
  const assets = new Map((doc.assets ?? []).map((a) => [a.id, a]));
  const copy = structuredClone(doc);
  const warnings = [];
  const fps = copy.timeline.fps ?? 30;
  for (const scene of copy.timeline.scenes) {
    const laid = narrationLayout(scene, assets);
    if (!laid.length) continue;
    const needed = Math.max(...laid.map((l) => l.end), laid.at(-1).end + (laid.at(-1).line.pauseAfter ?? 0));
    if (!laid.some((l) => l.measured)) {
      if (Math.max(...laid.map((l) => l.end)) > scene.duration + 0.05) warnings.push({code: 'NARRATION_ESTIMATE_OVERRUN', sceneId: scene.id, message: `the unrecorded lines may need about ${needed.toFixed(1)} s but the scene lasts ${scene.duration} s`});
      continue;
    }
    for (const {line, start, seconds, measured, moved} of laid) {
      if (measured) line.seconds = seconds;
      if (moved) {
        warnings.push({code: 'NARRATION_MOVED', sceneId: scene.id, message: `line "${line.id}" now starts at ${start} s so it does not overlap the line before it`});
        line.at = start;
      }
    }
    if (needed <= scene.duration + 0.001) continue;
    const before = scene.duration;
    scene.duration = round(Math.ceil(needed * fps - 1e-6) / fps);
    warnings.push({code: 'NARRATION_OVERRUN', sceneId: scene.id, message: `the narration and its pauses need ${needed.toFixed(2)} s, so the scene was lengthened from ${before} s to ${scene.duration} s`});
    for (const layer of scene.layers ?? []) {
      // A layer that lasted to the end of the scene still does.
      if (layer.duration !== undefined && (layer.at ?? 0) + layer.duration >= before - 0.01) layer.duration = round(layer.duration + scene.duration - before);
      if (layer.type !== 'video' || layer.freezeAt !== undefined) continue;
      const source = assets.get(layer.assetId)?.duration;
      const {to} = sourceRange(scene, layer);
      warnings.push({code: 'VIDEO_EXTENDED', sceneId: scene.id, message: `clip "${layer.id}" now plays to ${to} s of its source${source && to > source + 0.05 ? `, past its end at ${source} s; check the last frames` : ''}`});
    }
  }
  const total = totalSeconds(copy);
  let proposal = null;
  if (hardTargetSeconds > 0 && total > hardTargetSeconds + 0.05) {
    proposal = retiming(sceneTimes(copy).map((s) => s.scene), assets, total, hardTargetSeconds);
    warnings.push({code: 'DURATION_TARGET_EXCEEDED', message: `the video lasts ${total} s, ${proposal.overBySeconds} s over its ${hardTargetSeconds} s limit; nothing was cut. See the retiming proposal`, proposal});
  }
  return {doc: copy, warnings, proposal};
};
