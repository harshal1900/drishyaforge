// Scene mouth cues from the word timings of each speaker's lines. The shapes are guessed from spelling, so every cue
// is marked approximate: this is not phoneme lip-sync. Nothing here listens to audio.
import {narrationTimes} from '../src/timeline/audio.ts';
import {mouthCues} from './audio/word-timings.mjs';

const VISEMES = {closed: 'mm', round: 'oh', wide: 'ee', open: 'aa', teeth: 'ff'};
const round = (t) => Math.round(t * 1000) / 1000;

/**
 * Cues for one scene. `timings` maps a line id to its words, [{text, start, end}] in seconds from the start of that
 * line's recording. Only a speaker with a character in the scene gets cues, so an off-screen narrator moves no mouth.
 * Returns {cues, missing: [line ids without timings], warnings}. A gap between cues is a mouth at rest.
 */
export const sceneMouthCues = (scene, timings = {}) => {
  const onScreen = new Set((scene.layers ?? []).filter((l) => l.type === 'character').map((l) => l.actorId ?? l.character));
  const lines = narrationTimes({assets: [], timeline: {fps: 30, scenes: [scene]}, brief: {}, audio: {}});
  const found = [], missing = [], warnings = [];
  for (const {line, start, end} of lines) {
    const speakerId = line.speakerId ?? scene.speakerId;
    if (!speakerId || !onScreen.has(speakerId) || line.muted || line.volume === 0) continue;
    const words = timings[line.id];
    if (!words?.length) { missing.push(line.id); continue; }
    // Where the line's length is measured, nothing is shaped past its end.
    const limit = line.seconds === undefined ? scene.duration : Math.min(scene.duration, end);
    for (const {shape, start: from, end: to} of mouthCues(words).cues) {
      const cue = {start: round(start + from), end: round(Math.min(limit, start + to)), viseme: VISEMES[shape], speakerId, approximate: true};
      if (VISEMES[shape] && cue.end > cue.start) found.push(cue);
    }
  }
  // A scene holds one cue at a time, so when two people talk at once the one who started keeps the mouth track.
  const cues = [];
  const cut = new Set();
  for (const cue of found.sort((a, b) => a.start - b.start)) {
    const free = cues.at(-1)?.end ?? 0;
    if (cue.start < free - 0.001) cut.add(cue.speakerId);
    if (cue.end > Math.max(cue.start, free)) cues.push({...cue, start: Math.max(cue.start, free)});
  }
  for (const id of cut) warnings.push(`"${id}" speaks over someone else in scene "${scene.id}"; their mouth stays at rest where they overlap`);
  return {cues, missing, warnings};
};

/** Scenes whose mouth cues can be written from `timings`, each {sceneId, cues, missing, warnings} for updateScene. */
export const projectMouthCues = (doc, timings) => (doc.timeline?.scenes ?? [])
  .map((scene) => ({sceneId: scene.id, ...sceneMouthCues(scene, timings)}))
  .filter((r) => r.cues.length || r.missing.length);
