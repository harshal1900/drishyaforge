// Narration mode 'tts': records the document's lines and adds them to a render-time copy. Lines go to the voice
// services the person configured (engine/providers), in their order, and to the built-in local voice otherwise.
// The saved document is never changed.
import {constants, copyFileSync, mkdirSync} from 'node:fs';
import path from 'node:path';
import {baseLanguage, builtInLanguages, builtInReads, builtInVoice, lineLanguage, spokenText} from '../audio/language.mjs';
import {loadExpressiveFromEnv} from '../audio/voice.mjs';
import {asked, createSpeaker} from '../providers/speak.mjs';
import {openLineCache} from './line-cache.mjs';
import {EngineError} from '../schema.mjs';

const VOICE = /^[a-z]{2}_[a-z]{2,20}$/;

/** What one line asks for, with the project's narration settings filled in. */
const direction = (line, brief) => {
  const narration = brief.narration ?? {};
  return {
  language: lineLanguage(line, brief), text: spokenText(line, brief), voice: line.voice ?? narration.voice ?? 'am_puck', speed: line.speed ?? narration.speed ?? 1,
  delivery: line.delivery ?? narration.delivery ?? 'conversational',
  ...asked({pitch: line.pitch ?? narration.pitch, intensity: line.intensity ?? narration.intensity, emphasis: line.emphasis}),
  };
};
const spokenLines = (doc) => doc.timeline.scenes.flatMap((scene) => (scene.narration ?? [])
  .filter((n) => !n.assetId && n.text.trim()).map((line) => ({scene, line})));

/**
 * What recording this document would be charged, without sending anything. `estimatedUsd` is null when a
 * service in line to read has no configured price; such lines are not sent to it.
 */
export const narrationEstimate = (doc, {speaker = createSpeaker()} = {}) => {
  const byProvider = {};
  let total = 0, unpriced = false;
  for (const {line} of spokenLines(doc)) {
    const {provider, usd} = speaker.estimate(direction(line, doc.brief));
    byProvider[provider] = (byProvider[provider] ?? 0) + 1;
    if (usd === null) unpriced = true; else total += usd;
  }
  return {lines: spokenLines(doc).length, byProvider, estimatedUsd: unpriced ? null : total};
};

/**
 * For every spoken line, who would read it and what of its direction would not be performed. Nothing is
 * recorded or sent. `voice` null with a `blocked` reason means no voice here can read the line at all.
 */
export const voicePlan = (doc, {env = process.env, speaker = createSpeaker({env}), localOnly = false} = {}) => {
  const use = localOnly && speaker.providers.some((p) => p.remote) ? speaker.localOnly() : speaker;
  const lines = doc.timeline.scenes.flatMap((scene) => (scene.narration ?? []).filter((n) => n.assetId || n.text.trim()).map((line) => {
    const at = {sceneId: scene.id, lineId: line.id};
    if (line.assetId) return {...at, language: lineLanguage(line, doc.brief), provider: 'recorded', unsupported: []};
    const want = direction(line, doc.brief);
    const chosen = use.choose(want);
    if (chosen) return {...at, language: want.language, ...chosen};
    if (!builtInReads(want.text, want.language, env)) {
      return {...at, language: want.language, provider: null, voice: null, unsupported: [],
        blocked: `no voice set up here reads "${want.language}"; configure one, record the line or use captions only`};
    }
    const voice = builtInVoice(VOICE.test(want.voice) ? want.voice : 'am_puck', want.language);
    const speed = Math.min(2, Math.max(0.5, want.speed));
    const unsupported = [
      ...(want.delivery === 'conversational' ? [] : [{control: 'delivery', asked: want.delivery, performed: 'conversational', reason: 'the local voice has no emotion or whisper control'}]),
      ...(speed === want.speed ? [] : [{control: 'speed', asked: want.speed, performed: speed, reason: 'the local voice allows speed 0.5 to 2'}]),
      ...(voice === want.voice ? [] : [{control: 'voice', asked: want.voice, performed: voice, reason: `"${want.voice}" is not a local ${want.language} voice`}]),
      ...Object.entries(asked(want)).map(([control, value]) => ({control, asked: value, performed: null, reason: `the local voice has no ${control} control`})),
    ];
    return {...at, language: want.language, provider: 'kokoro', remote: false, voice, delivery: 'conversational', speed, unsupported};
  }));
  return {lines, ready: lines.every((l) => !l.blocked), unsupportedLines: lines.filter((l) => l.unsupported.length).map((l) => l.lineId)};
};

/**
 * tts/narrate.mjs takes per-line voices only through a cast, so each voice and speed becomes a speaker.
 * `skip` holds ids already recorded elsewhere; `substitute` replaces voice names the local voice does not have.
 */
export const ttsRequest = (doc, {skip = new Set(), substitute = false} = {}) => {
  const {narration = {}, language = 'en'} = doc.brief;
  const cast = {}, speakers = new Map(), queue = [], scenes = [], unsupported = new Set(), mapped = new Set(), controls = new Set();
  for (const scene of doc.timeline.scenes) {
    const lines = (scene.narration ?? []).filter((n) => !n.assetId && n.text.trim() && !skip.has(n.id));
    if (!lines.length) continue;
    const dialogue = lines.map((line) => {
      let {voice, speed, delivery, text, language: code} = direction(line, doc.brief);
      if (substitute && !VOICE.test(voice)) {
        unsupported.add(`voice:${voice}`);
        voice = 'am_puck';
      }
      // A voice reads the language it was made for.
      const made = builtInVoice(voice, code);
      if (made !== voice) mapped.add(`"${voice}" is not a ${code} voice; ${made} read the ${code} lines`);
      voice = made;
      if (!VOICE.test(voice) || !(speed >= 0.5 && speed <= 2)) throw new EngineError('TTS_UNSUPPORTED', `line "${line.id}" needs a voice such as am_puck and a speed from 0.5 to 2`);
      // The local voice cannot perform an emotion; saying so is better than faking it with volume or pitch.
      if (delivery !== 'conversational') unsupported.add(delivery);
      for (const control of Object.keys(asked(direction(line, doc.brief)))) controls.add(control);
      const key = `${voice}:${speed}:${code}`;
      if (!speakers.has(key)) { speakers.set(key, `v${speakers.size}`); cast[speakers.get(key)] = {voice, speed, ...(code === 'en' ? {} : {language: code})}; }
      queue.push({sceneId: scene.id, lineId: line.id, index: queue.filter((q) => q.sceneId === scene.id).length});
      return {who: speakers.get(key), say: text};
    });
    scenes.push({id: scene.id, dialogue});
  }
  // Once one speaker reads another language, every speaker says which.
  if (Object.values(cast).some((c) => c.language)) for (const c of Object.values(cast)) c.language ??= 'en';
  return {
    queue,
    spec: {episode: 'timeline', take: 'narration', cast, scenes},
    project: {language, voice: {voice: narration.voice ?? 'am_puck', speed: narration.speed ?? 1}},
    warnings: [...[...unsupported].map((d) => (d.startsWith('voice:')
      ? {code: 'VOICE_FALLBACK', message: `the local voice has no voice "${d.slice(6)}"; its default was used`}
      : {code: 'DELIVERY_UNSUPPORTED', message: `the local voice cannot perform "${d}"; lines were read conversationally`})),
    ...[...mapped].map((message) => ({code: 'VOICE_MAPPED', message})),
    ...[...controls].map((control) => ({code: 'CONTROL_UNSUPPORTED', message: `the local voice has no ${control} control; it was not applied`}))],
  };
};

export const addNarration = async ({doc, workDir, stageDir, files, synthesize, signal, speaker, localOnly = false, env = process.env, permit, scope, onTake}) => {
  const lines = spokenLines(doc);
  if (!lines.length) return {doc, warnings: [], voices: []};
  if (!speaker) await loadExpressiveFromEnv(env);
  // `localOnly`: nothing may leave this machine or be charged, whatever services are configured.
  const refused = localOnly && (speaker ?? createSpeaker({env})).providers.some((p) => p.remote);
  // A speech program or server on this machine (Piper, for one) is still used.
  speaker ??= createSpeaker({env, cacheDir: path.join(workDir, 'remote'), signal, permit, scope, onFailedCharge: onTake});
  if (localOnly && speaker.providers.some((p) => p.remote)) speaker = speaker.localOnly?.() ?? {providers: []};
  // With `narration.strict` a direction nothing here performs stops the render before anything is recorded or charged.
  if (doc.brief.narration?.strict) {
    const missed = voicePlan(doc, {env, speaker}).lines.flatMap((l) => l.unsupported.map((u) => ({lineId: l.lineId, ...u})));
    if (missed.length) throw new EngineError('UNSUPPORTED', `strict narration: ${missed.slice(0, 3).map((u) => `line "${u.lineId}": ${u.reason}`).join('; ')}${missed.length > 3 ? ` (and ${missed.length - 3} more)` : ''}`, missed);
  }
  const copy = structuredClone(doc);
  const warnings = refused ? [{code: 'VOICE_FALLBACK', message: 'outside voice services were not used: their price was not accepted for this render'}] : [];
  mkdirSync(path.join(stageDir, 'tts'), {recursive: true});
  let count = 0;
  // Who spoke each line, for the rights report and the credits. No record means the built-in local voice.
  const voices = [];
  const builtIn = (lineId, voice) => voices.push({lineId, provider: 'kokoro', model: 'kokoro', voice});
  const attach = (sceneId, lineId, source, name, seconds, rights) => {
    const id = `tts-line-${count++}`;
    const staged = `tts/${name}`;
    copyFileSync(source, path.join(stageDir, staged), constants.COPYFILE_FICLONE);
    files[id] = staged;
    copy.assets.push({id, kind: 'audio', file: staged, duration: seconds, ...(rights ? {rights} : {})});
    const scene = copy.timeline.scenes.find((s) => s.id === sceneId);
    Object.assign(scene.narration.find((l) => l.id === lineId), {assetId: id, seconds});
  };

  const done = new Set(), services = new Set(), timings = {};
  // Takes used, by service; `estimatedUsd` is for takes made now and is null when a price is not configured.
  const usage = {providers: {}, localLines: 0, localReused: 0};
  if (speaker.providers.length) {
    for (const {scene, line} of lines) {
      const quoted = speaker.estimate?.(direction(line, doc.brief)).usd ?? null;
      const {take, warnings: notes} = await speaker.speak(direction(line, doc.brief));
      warnings.push(...notes);
      if (!take) continue;
      attach(scene.id, line.id, take.file, path.basename(take.file), take.seconds, take.rights);
      done.add(line.id);
      services.add(take.provider);
      const count = usage.providers[take.provider] ??= {lines: 0, reused: 0, estimatedUsd: 0};
      count.lines++;
      if (take.reused) count.reused++;
      else {
        count.estimatedUsd = quoted === null || count.estimatedUsd === null ? null : count.estimatedUsd + quoted;
        if (speaker.providers.find((p) => p.id === take.provider)?.remote) onTake?.({provider: take.provider, estimatedUsd: quoted});
      }
      voices.push({lineId: line.id, provider: take.provider, model: take.rights?.model, voice: take.rights?.voice, rights: take.rights});
    }
    if (done.size) warnings.push({code: 'AI_VOICE', message: `narration was synthesised by ${[...services].join(', ')} (an AI-generated voice; label it where required)`});
  }

  const substitute = localOnly || speaker.providers.length > 0;
  const whole = ttsRequest(doc, {skip: done, substitute});
  if (whole.queue.length) warnings.push(...whole.warnings);
  // Lines recorded before are reused; only new or changed ones go to the voice.
  const cache = openLineCache(path.join(workDir, 'lines'));
  const wanted = new Map(lines.filter(({line}) => !done.has(line.id)).map(({line}) => {
    const asked = direction(line, doc.brief);
    const voice = builtInVoice(substitute && !VOICE.test(asked.voice) ? 'am_puck' : asked.voice, asked.language);
    return [line.id, voice === asked.voice ? asked : {...asked, voice}];
  }));
  for (const {scene, line} of lines) {
    const take = wanted.has(line.id) && cache.get(wanted.get(line.id));
    if (!take) continue;
    attach(scene.id, line.id, take.file, take.name, take.seconds);
    if (take.phones) timings[line.id] = {phones: take.phones};
    builtIn(line.id, wanted.get(line.id).voice);
    done.add(line.id);
    usage.localLines++;
    usage.localReused++;
  }

  const request = ttsRequest(doc, {skip: done, substitute});
  if (request.queue.length) {
    // Reading another language with the English voice would be a silent substitution. A project in another
    // language is left to the recorder, which says so (or is set to captions only); a single such line in an
    // English project, or another script marked as English, it could not notice, so those stop here.
    const asked = request.queue.map((q) => wanted.get(q.lineId));
    const own = baseLanguage(doc.brief.language);
    const spoken = builtInLanguages(env);
    // A project in a language not set up here is left to the recorder, which says what is missing.
    const beyond = asked.filter((w) => (spoken.includes(w.language) ? !builtInReads(w.text, w.language, env) : w.language !== own));
    if (beyond.length) {
      const languages = [...new Set(beyond.map((w) => w.language))].join(', ');
      const why = warnings.filter((w) => w.code === 'VOICE_FALLBACK' || w.code === 'LANGUAGE_UNSUPPORTED').map((w) => w.message);
      throw new EngineError('TTS_UNSUPPORTED', [`${beyond.length} line(s) (${languages}) cannot be read by the local voice as set up here; configure a voice that speaks them (Hindi needs only eSpeak NG, see docs/VOICE.md), record them, or use captions only`, ...new Set(why)].join('; '));
    }
    const other = asked.find((w) => w.language !== 'en');
    const project = {...request.project, language: other ? other.language : 'en', voice: {...request.project.voice, voice: builtInVoice(request.project.voice.voice, other ? other.language : 'en')}};
    const {dir, narration} = await synthesize({spec: request.spec, project, workDir, signal});
    for (const {sceneId, lineId, index} of request.queue) {
      const take = narration.scenes?.[sceneId]?.[index];
      if (!take || !/^[\w.-]+\.wav$/.test(take.file) || !(take.seconds > 0)) throw new EngineError('TTS_FAILED', `no recording for line "${lineId}"`);
      const kept = cache.put(wanted.get(lineId), path.join(dir, take.file), take);
      attach(sceneId, lineId, kept.file, kept.name, kept.seconds);
      if (kept.phones) timings[lineId] = {phones: kept.phones};
      builtIn(lineId, wanted.get(lineId).voice);
      usage.localLines++;
    }
  }
  // One notice per distinct problem, not one per line.
  return {doc: copy, voices, warnings: [...new Map(warnings.map((w) => [`${w.code} ${w.message}`, w])).values()], usage, timings};
};
