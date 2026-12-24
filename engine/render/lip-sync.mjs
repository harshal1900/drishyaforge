// Mouth cues for a render, from the takes that will actually be heard. Scenes with authored cues are left alone.
// The saved document is never changed: this works on the render's copy, after the narration has been laid out.
import path from 'node:path';
import {spokenText, lineLanguage} from '../audio/language.mjs';
import {localSpeechFromEnv} from '../audio/recognisers.mjs';
import {alignSpeech} from '../audio/speech-align.mjs';
import {sceneMouthCues} from '../rig-mouth.mjs';

const HOW = {model: 'timed by the voice model', aligner: 'timed by the aligner', recogniser: 'timed by the recogniser (approximate)',
  transcript: 'timed from the transcript (approximate)', estimate: 'estimated from the loudness of the take (approximate)'};

const onScreen = (scene) => new Set((scene.layers ?? []).filter((l) => l.type === 'character').map((l) => l.actorId ?? l.character));

/** Lines whose speaker is drawn in their scene and whose mouth nobody has written cues for. */
const wanted = (doc) => doc.timeline.scenes.filter((s) => !s.mouthCues?.length).flatMap((scene) => {
  const drawn = onScreen(scene);
  return (scene.narration ?? []).filter((n) => n.assetId && !n.muted && n.volume !== 0 && drawn.has(n.speakerId ?? scene.speakerId)).map((line) => ({scene, line}));
});

/** A transcript of single timed words for the line's recording, or null. */
const transcribed = (doc, line) => {
  const segments = doc.transcripts?.[line.assetId]?.segments ?? [];
  return segments.length && segments.every((s) => !/\s/.test(String(s.text).trim())) ? segments.map(({text, start, end}) => ({text, start, end})) : null;
};

/**
 * `timings` are those the voice itself reported, by line id. `speech` may give {aligner, transcriber}; by default
 * the person's configured tools are used. Returns {doc, warnings}.
 */
export const lipSync = async ({doc, files, stageDir, timings = {}, cacheDir, env = process.env, speech, signal}) => {
  if (doc.brief?.narration?.lipSync === false) return {doc, warnings: []};
  const lines = wanted(doc);
  if (!lines.length) return {doc, warnings: []};
  const tools = speech ?? localSpeechFromEnv(env);
  const found = {}, counts = {}, warnings = new Set(), untimed = [];
  for (const {line} of lines) {
    const words = timings[line.id] ? null : transcribed(doc, line);
    let made = timings[line.id] ? {...timings[line.id], method: 'model'} : words ? {words, method: 'transcript'} : null;
    if (!made && files[line.assetId]) {
      made = await alignSpeech(path.join(stageDir, files[line.assetId]), spokenText(line, doc.brief),
        {language: lineLanguage(line, doc.brief), aligner: tools.aligner, transcriber: tools.transcriber, cacheDir, signal});
      for (const w of made?.warnings ?? []) warnings.add(w);
    }
    if (!made) { untimed.push(line.id); continue; }
    found[line.id] = made;
    counts[made.method] = (counts[made.method] ?? 0) + 1;
  }
  const copy = structuredClone(doc);
  for (const scene of copy.timeline.scenes) {
    if (scene.mouthCues?.length) continue;
    const {cues} = sceneMouthCues(scene, found);
    if (cues.length) scene.mouthCues = cues;
  }
  const said = Object.entries(counts).map(([method, n]) => `${n} line(s) ${HOW[method]}`);
  return {doc: copy, warnings: [
    ...(said.length ? [{code: 'LIP_SYNC', message: `mouth shapes: ${said.join('; ')}`}] : []),
    ...[...warnings].map((message) => ({code: 'LIP_SYNC_TOOL', message})),
    ...(untimed.length ? [{code: 'LIP_SYNC_MISSING', message: `no timing for line(s) ${untimed.join(', ')}; their speaker's mouth stays at rest`}] : []),
  ]};
};
