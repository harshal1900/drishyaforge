// Narration mode 'tts': records the document's lines with the local voice and adds them to a render-time copy.
// The saved document is never changed.
import {constants, copyFileSync, mkdirSync} from 'node:fs';
import path from 'node:path';
import {EngineError} from '../schema.mjs';

const VOICE = /^[a-z]{2}_[a-z]{2,20}$/;

/** tts/narrate.mjs takes per-line voices only through a cast, so each voice and speed becomes a speaker. */
export const ttsRequest = (doc) => {
  const {narration = {}, language = 'en'} = doc.brief;
  const cast = {}, speakers = new Map(), queue = [], scenes = [], unsupported = new Set();
  for (const scene of doc.timeline.scenes) {
    const lines = (scene.narration ?? []).filter((n) => !n.assetId && n.text.trim());
    if (!lines.length) continue;
    const dialogue = lines.map((line) => {
      const voice = line.voice ?? narration.voice ?? 'am_puck', speed = line.speed ?? narration.speed ?? 1;
      if (!VOICE.test(voice) || !(speed >= 0.5 && speed <= 2)) throw new EngineError('TTS_UNSUPPORTED', `line "${line.id}" needs a voice such as am_puck and a speed from 0.5 to 2`);
      const delivery = line.delivery ?? narration.delivery ?? 'conversational';
      // The local voice cannot perform an emotion; saying so is better than faking it with volume or pitch.
      if (delivery !== 'conversational') unsupported.add(delivery);
      const key = `${voice}:${speed}`;
      if (!speakers.has(key)) { speakers.set(key, `v${speakers.size}`); cast[speakers.get(key)] = {voice, speed}; }
      queue.push({sceneId: scene.id, lineId: line.id, index: queue.filter((q) => q.sceneId === scene.id).length});
      return {who: speakers.get(key), say: line.text};
    });
    scenes.push({id: scene.id, dialogue});
  }
  return {
    queue,
    spec: {episode: 'timeline', take: 'narration', cast, scenes},
    project: {language, voice: {voice: narration.voice ?? 'am_puck', speed: narration.speed ?? 1}},
    warnings: [...unsupported].map((d) => ({code: 'DELIVERY_UNSUPPORTED', message: `the local voice cannot perform "${d}"; lines were read conversationally`})),
  };
};

export const addNarration = async ({doc, workDir, stageDir, files, synthesize, signal}) => {
  const request = ttsRequest(doc);
  if (!request.queue.length) return {doc, warnings: []};
  const {dir, narration} = await synthesize({spec: request.spec, project: request.project, workDir, signal});
  const copy = structuredClone(doc);
  const warnings = [...request.warnings];
  mkdirSync(path.join(stageDir, 'tts'), {recursive: true});
  request.queue.forEach(({sceneId, lineId, index}, n) => {
    const take = narration.scenes?.[sceneId]?.[index];
    if (!take || !/^[\w.-]+\.wav$/.test(take.file) || !(take.seconds > 0)) throw new EngineError('TTS_FAILED', `no recording for line "${lineId}"`);
    const id = `tts-line-${n}`;
    const staged = `tts/${take.file}`;
    copyFileSync(path.join(dir, take.file), path.join(stageDir, staged), constants.COPYFILE_FICLONE);
    files[id] = staged;
    copy.assets.push({id, kind: 'audio', file: staged, duration: take.seconds});
    const scene = copy.timeline.scenes.find((s) => s.id === sceneId);
    Object.assign(scene.narration.find((l) => l.id === lineId), {assetId: id, seconds: take.seconds});
  });
  return {doc: copy, warnings};
};
