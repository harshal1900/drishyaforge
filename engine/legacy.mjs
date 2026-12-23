// Brings a legacy episode (project.json and episode.json, rendered by scripts/video.mjs) into the project engine as
// ordinary operations, so both are edited, checked and approved by one core. The episode is only read and the
// legacy pipeline is unchanged. Words, order, cast, pictures and claims carry over; the look of the legacy React
// templates does not, and everything left out is listed. Times are estimated until narration is recorded.
import {existsSync} from 'node:fs';
import path from 'node:path';
import {loadEpisode, config, readJson} from '../scripts/lib/studio.mjs';
import {resolve} from '../scripts/lib/creative.mjs';
import {EXAMPLE_CHARACTERS} from './rig.mjs';
import {EngineError, FORMATS, GENRES, TRANSITIONS} from './schema.mjs';

const WORDS_PER_SECOND = 2.6; // as scripts/validate.mjs estimates
const MEDIA = {'.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image', '.svg': 'image', '.mp4': 'video', '.mov': 'video', '.webm': 'video'};
const round = (t) => Math.round(t * 1000) / 1000;
const plain = (s) => String(s ?? '').replace(/\*\*/g, '').trim();
const words = (s) => s.split(/\s+/).filter(Boolean).length;

/** Every picture or clip a scene's settings name. */
const filesIn = (value, found = []) => {
  if (typeof value === 'string') { if (MEDIA[path.posix.extname(value).toLowerCase()]) found.push(value); } else if (value && typeof value === 'object') for (const v of Object.values(value)) filesIn(v, found);
  return found;
};

const ids = () => {
  const used = new Set();
  return (wanted) => {
    const base = String(wanted).replace(/[^a-z0-9_-]+/gi, '-').replace(/^[_-]+/, '').slice(0, 56) || 'item';
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };
};

/** Scene time of a story beat: [line, fraction] or a phrase from the narration plus seconds. */
const beatTime = (at, lines, length) => {
  const [what, extra = 0] = typeof at === 'string' ? [at] : at ?? [0, 0];
  if (typeof what === 'number') return lines[what] ? lines[what].at + lines[what].seconds * extra : length * extra;
  const line = lines.find((l) => l.say.includes(what));
  return line ? line.at + line.seconds * (line.say.indexOf(what) / Math.max(1, line.say.length)) + extra : undefined;
};

/**
 * Reads an episode folder. Answers {name, brief, media: [{key, file}], build(assetIds) -> ops, unmapped, sources};
 * `assetIds` maps a media key to the id its imported file got.
 */
export const readEpisode = (folder) => {
  let loaded, resolved;
  try {
    loaded = loadEpisode(folder);
    resolved = resolve(loaded);
  } catch (error) { throw new EngineError('BAD_REQUEST', error.message); }
  if (resolved.problems.length) throw new EngineError('VALIDATION_FAILED', `the episode has problems: ${resolved.problems.slice(0, 3).join('; ')}`, resolved.problems.map((message) => ({path: 'episode', message})));
  const {dir, spec: original} = loaded;
  const {spec, project, video} = resolved;
  const unmapped = new Set();
  const note = (message) => unmapped.add(message);

  const voice = project.voice ?? {};
  const engine = voice.engine ?? readJson('config/voice.json').engine;
  const formats = (resolved.formats ?? []).filter((f) => FORMATS.includes(f));
  const spoken = (spec.scenes ?? []).some((s) => s.say?.length || s.dialogue?.length);
  const brief = {
    genre: GENRES.includes(video?.genre) ? video.genre : 'explainer',
    goal: String(project.subject ?? '').slice(0, 500),
    ...(typeof project.audience === 'string' ? {audience: project.audience} : {}),
    ...(typeof project.language === 'string' ? {language: project.language} : {}),
    ...(project.duration?.targetSeconds ? {durationTargetSeconds: project.duration.targetSeconds} : {}),
    ...(formats.length ? {formats} : {}),
    narration: {mode: spoken && engine !== 'none' ? 'tts' : 'none', voice: voice.voice ?? 'am_puck', speed: voice.speed ?? 1, delivery: 'conversational'},
    captions: {enabled: video?.captions?.enabled !== false},
  };
  if (voice.pronunciations && Object.keys(voice.pronunciations).length) note('pronunciation spellings are not carried over');
  if (video?.audio?.music?.enabled !== false) note('music and sound effects are not carried over; add audio tracks');

  const cast = Object.entries(spec.cast ?? {}).map(([id, c]) => {
    const drawn = [c.character, id].find((name) => EXAMPLE_CHARACTERS.includes(name));
    if (!drawn) note(`cast member "${id}" has no character rig in the project engine, so only the voice is carried over`);
    return {id, name: c.name ?? id, ...(c.voice ? {voiceId: c.voice} : {}), ...(drawn ? {rig: drawn} : {})};
  });
  const member = new Map(cast.map((c) => [c.id, c]));

  const fps = config().output.fps;
  const pacing = {...config().animation, ...video?.pacing};
  const makeId = ids();
  const media = new Map();
  const mediaKey = (file) => {
    const prefix = `episodes/${original.episode}/`;
    const full = path.resolve(dir, file.startsWith(prefix) ? file.slice(prefix.length) : file);
    if (!full.startsWith(path.resolve(dir) + path.sep) || !existsSync(full)) { note(`picture "${file}" was not found in the episode folder`); return undefined; }
    media.set(full, {key: full, file: full, kind: MEDIA[path.extname(full).toLowerCase()]});
    return full;
  };

  const scenes = (spec.scenes ?? []).map((scene, index) => {
    const sceneId = makeId(scene.id);
    const say = scene.dialogue ? scene.dialogue.map((l) => ({say: l.say, who: l.who})) : (scene.say ?? []).map((s) => ({say: s}));
    let at = (index ? pacing.gapSeconds / 2 : pacing.leadSeconds) + (scene.delaySeconds ?? 0);
    const lines = say.map((line) => {
      const seconds = Math.max(0.6, words(line.say) / (WORDS_PER_SECOND * (member.get(line.who) ? spec.cast[line.who].speed ?? voice.speed ?? 1 : voice.speed ?? 1)));
      const timed = {...line, at, seconds};
      at += seconds + pacing.gapSeconds;
      return timed;
    });
    const estimate = lines.length ? at - pacing.gapSeconds / 2 + (scene.holdSeconds ?? 0) + (index === spec.scenes.length - 1 ? pacing.tailSeconds : 0) : scene.seconds ?? 4;
    const duration = round(Math.min(3600, Math.max(1, Math.round(estimate * fps) / fps)));
    const narration = lines.map((line, i) => {
      if (line.say.length > 2000) note(`a line in scene "${scene.id}" was cut at 2000 characters`);
      const speaker = member.get(line.who);
      return {id: `${sceneId}-n${i + 1}`, text: line.say.slice(0, 2000), ...(speaker ? {speakerId: speaker.id, ...(speaker.voiceId ? {voice: speaker.voiceId} : {}), ...(spec.cast[speaker.id].speed ? {speed: spec.cast[speaker.id].speed} : {})} : {})};
    });
    return {scene, sceneId, duration, lines, narration};
  });

  note('scene templates, backgrounds, animations and on-screen labels beyond titles and text are not reproduced; review every scene');
  if (spoken) note('scene lengths are estimated from the words until narration is recorded');
  if (scenes.some((s) => s.scene.dialogue)) note('dialogue poses, expressions and reactions are not carried over');

  /** The layers of a scene, built once the pictures have their asset ids. */
  const layersOf = ({scene, sceneId, duration, lines}, assetIds) => {
    let n = 0;
    const layers = [];
    const add = (layer, from = 0, to = duration) => {
      const at = round(Math.min(Math.max(0, from), duration - 0.1));
      layers.push({id: `${sceneId}-l${++n}`, ...layer, ...(at ? {at} : {}), ...(to < duration - 0.05 ? {duration: round(Math.max(0.1, to - at))} : {})});
    };
    const picture = (file, from, to) => {
      const key = mediaKey(file);
      if (key && assetIds[key]) add({type: media.get(key).kind, assetId: assetIds[key], fit: 'contain'}, from, to);
    };
    const titled = (type, value, from, to) => { const text = plain(value).slice(0, 500); if (text) add({type, text}, from, to); };

    if (scene.template === 'story') {
      const beats = scene.props?.beats ?? [];
      const times = [];
      for (const [i, beat] of beats.entries()) {
        const found = beatTime(beat.at, lines, duration);
        if (found === undefined) note(`a moment in scene "${scene.id}" could not be placed in time`);
        times.push(Math.min(duration - 0.1, Math.max(times[i - 1] ?? 0, found ?? times[i - 1] ?? 0)));
      }
      for (const [i, beat] of beats.entries()) {
        const from = times[i], to = Math.max(from + 0.1, times[i + 1] ?? duration);
        for (const file of new Set(filesIn(beat))) picture(file, from, to);
        titled('title', beat.heading, from, to);
        titled('text', [beat.big, beat.sub].filter((v) => typeof v === 'string').join('\n'), from, to);
        if (beat.badge) titled('lowerThird', beat.badge, from, to);
      }
    } else {
      for (const file of new Set(filesIn(scene.props))) picture(file);
      titled('title', scene.props?.title ?? scene.props?.heading);
    }
    if (scene.badge) titled('lowerThird', scene.badge);
    if (scene.dialogue) {
      const order = (scene.props?.order ?? cast.map((c) => c.id)).filter((id) => member.get(id)?.rig);
      for (const [i, id] of order.entries()) {
        const w = Math.min(0.4, 0.9 / order.length);
        add({type: 'character', actorId: id, box: {x: round((i + 0.5) / order.length - w / 2), y: 0.3, w: round(w), h: 0.55}});
      }
    }
    return layers;
  };

  // Listing the pictures before they are imported needs one pass with no ids.
  for (const entry of scenes) layersOf(entry, {});

  const sourcesFile = path.join(dir, 'sources.json');
  const sources = existsSync(sourcesFile) ? readJson(sourcesFile).sources ?? [] : [];
  const claims = sources.flatMap((s) => (s.claims ?? []).map((text) => ({text, from: s.url, evidence: []})));
  if (claims.length) note('sources are listed as claims to check: give research_check each source\'s text and a quote before calling them supported');

  const transition = video?.transition ?? 'zoom';
  return {
    name: String(project.title ?? original.episode).slice(0, 120),
    brief,
    media: [...media.values()].map(({key, file}) => ({key, file})),
    sources: sources.map(({title, url, publisher, accessed}) => ({title, url, publisher, accessed})),
    unmapped: () => [...unmapped],
    build: (assetIds = {}) => [
      ...(cast.length ? [{op: 'setCast', cast}] : []),
      ...scenes.map((entry, i) => ({op: 'addScene', scene: {
        id: entry.sceneId, duration: entry.duration, layers: layersOf(entry, assetIds), narration: entry.narration,
        ...(i && TRANSITIONS.includes(transition) && transition !== 'cut' ? {transitionIn: {type: transition, seconds: 0.25}} : {}),
      }})),
      ...(claims.length ? [{op: 'setResearch', research: {sources: [], claims}}] : []),
    ],
  };
};
