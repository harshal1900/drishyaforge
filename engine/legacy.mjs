// Brings a legacy episode (project.json and episode.json, rendered by scripts/video.mjs) into the project engine as
// ordinary operations, so both are edited, checked and approved by one core. The episode is only read and the
// legacy pipeline is unchanged. Words, order, cast, pictures, recorded takes, sound and claims carry over. Each scene
// is drawn by its own legacy template (a `legacy` layer, see legacy-layer.mjs); with `look: 'layers'` it becomes plain
// engine layers instead, which can be edited piece by piece but do not look the same. Everything left out is listed.
// Timing follows the legacy rules, from recorded takes when they match the words and from an estimate otherwise.
import {existsSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {loadEpisode, config, publicDir, readJson} from '../scripts/lib/studio.mjs';
import {resolve} from '../scripts/lib/creative.mjs';
import {EXAMPLE_CHARACTERS} from './rig.mjs';
import {EngineError, FORMATS, GENRES, TRANSITIONS} from './schema.mjs';
import {ASSET_REF, pictureSlots} from './legacy-layer.mjs';
import {CAPTION_POSITIONS, isColor} from './style.mjs';
import {source} from './ts.mjs';

const {buildTimeline, momentFrame} = await source('studio/timeline.ts');
const {soundtrack} = await source('studio/soundtrack.ts');
const {stateAt} = await source('studio/dialogue.ts');

const WORDS_PER_SECOND = 2.6; // as scripts/validate.mjs estimates
const MEDIA = {'.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image', '.svg': 'image', '.mp4': 'video', '.mov': 'video', '.webm': 'video'};
const round = (t) => Math.round(t * 1000) / 1000;
const plain = (s) => String(s ?? '').replace(/\*\*/g, '').trim();
const words = (s) => s.split(/\s+/).filter(Boolean).length;
/** A take's subtitle times for the project, or none of them when one could not be used: the episode is still converted. */
const recordedPhrases = (cues) => {
  const all = Array.isArray(cues) ? cues : [];
  const usable = all.every((c, i) => typeof c?.text === 'string' && Number.isFinite(c.start) && Number.isFinite(c.end) && c.end >= c.start && c.start >= (i ? all[i - 1].start : 0));
  return usable ? all.map(({text, start, end}) => ({text, start, end})) : [];
};
const decibels = (gain) => Math.max(-60, Math.min(12, round(20 * Math.log10(Math.max(gain, 0.001)))));
/** The settings of each story view that have an equivalent in the project engine; any other is reported. */
const VIEWS = {headline: ['big', 'sub', 'small'], tree: ['rows', 'note'], compare: ['sides'], map: ['nodes', 'messages', 'active', 'banner', 'code', 'note'],
  transform: ['input', 'fn', 'output', 'outside', 'cues'], code: ['code', 'note'], app: ['shots', 'stamp', 'size'], media: ['layers'], video: ['file', 'startAt', 'wide', 'width', 'height']};
/** Settings of the other templates that carry over, besides their title and pictures. */
const TEMPLATES = {closing: ['headline', 'takeaway'], compare: ['sides'], code: ['code', 'file'], architecture: ['nodes', 'messages']};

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

/**
 * Reads an episode folder. Answers {name, brief, media: [{key, file}], build(assetIds) -> ops, unmapped, sources};
 * `assetIds` maps a media key to the id its imported file got. A media entry may carry `rights` to declare.
 * `sounds` is the render cache holding recorded takes and generated sounds; it is only read.
 */
export const readEpisode = (folder, {sounds: cache = publicDir(), look = 'legacy'} = {}) => {
  if (!['legacy', 'layers'].includes(look)) throw new EngineError('BAD_REQUEST', 'look must be legacy or layers');
  const faithful = look === 'legacy';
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
  const pronunciations = {...readJson('config/voice.json').pronunciations, ...voice.pronunciations};
  const spellings = Object.keys(pronunciations).length;
  if (Object.keys(pronunciations).some((k) => /[\\[\]()*+?^${}|]/.test(k))) note('some pronunciation spellings use pattern characters, which the project engine reads as plain text');
  const brief = {
    genre: GENRES.includes(video?.genre) ? video.genre : 'explainer',
    goal: String(project.subject ?? '').slice(0, 500),
    ...(typeof project.audience === 'string' ? {audience: project.audience} : {}),
    ...(typeof project.language === 'string' ? {language: project.language} : {}),
    ...(project.duration?.targetSeconds ? {durationTargetSeconds: project.duration.targetSeconds} : {}),
    ...(formats.length ? {formats} : {}),
    narration: {mode: spoken && engine !== 'none' ? 'tts' : 'none', voice: voice.voice ?? 'am_puck', speed: voice.speed ?? 1, delivery: 'conversational', ...(spellings ? {pronunciations} : {})},
    captions: {enabled: video?.captions?.enabled !== false},
  };
  if (video?.captions?.position && CAPTION_POSITIONS.includes(video.captions.position)) brief.captions.position = video.captions.position;
  if (video?.captions?.speakerNames) brief.captions.speakerNames = true;
  if (video?.captions?.size) brief.captions.size = Math.max(0.5, Math.min(2, round(video.captions.size / 46)));

  const cast = Object.entries(spec.cast ?? {}).map(([id, c]) => {
    const drawn = [c.character, id].find((name) => EXAMPLE_CHARACTERS.includes(name));
    if (!drawn) { if (!faithful) note(`cast member "${id}" has no character rig in the project engine, so only the voice is carried over`); }
    else if (!faithful) {
      const stock = readJson(`characters/${drawn}.json`);
      if (c.body !== stock.body || JSON.stringify(c.colors) !== JSON.stringify(stock.colors)) note(`cast member "${id}" is drawn with the stock ${drawn} figure; its own colours or body are not carried over`);
    }
    return {id, name: c.name ?? id, ...(isColor(c.colors?.accent) ? {captionColor: c.colors.accent} : {}), ...(c.voice ? {voiceId: c.voice} : {}), ...(drawn ? {rig: drawn} : {})};
  });
  const member = new Map(cast.map((c) => [c.id, c]));

  const fps = config().output.fps;
  const pacing = {...config().animation, ...video?.pacing};
  const makeId = ids();
  const media = new Map();
  const keep = (full, extra = {}) => {
    media.set(full, {key: full, file: full, kind: MEDIA[path.extname(full).toLowerCase()] ?? 'audio', ...extra});
    return full;
  };
  const inside = (root, file) => {
    const full = path.resolve(root, file);
    // Compared as real paths too, so a linked folder cannot reach outside.
    return full.startsWith(path.resolve(root) + path.sep) && existsSync(full) && realpathSync(full).startsWith(realpathSync(root) + path.sep) ? full : undefined;
  };
  const episodeFile = (file) => {
    const prefix = `episodes/${original.episode}/`;
    return inside(dir, file.startsWith(prefix) ? file.slice(prefix.length) : file);
  };
  const mediaKey = (file) => {
    const full = episodeFile(file);
    if (!full) { note(`picture "${file}" was not found in the episode folder`); return undefined; }
    return keep(full);
  };

  // Recorded takes of the last legacy render, used only when every line still has the same words.
  const takeDir = path.join(cache, 'episodes', String(spec.episode), String(spec.take));
  const recorded = engine !== 'none' && existsSync(path.join(takeDir, 'narration.json')) ? readJson(path.join(takeDir, 'narration.json')).scenes ?? {} : {};
  const linesOf = (scene) => (scene.dialogue ? scene.dialogue.map((l) => ({say: l.say, who: l.who})) : (scene.say ?? []).map((s) => ({say: s})));
  const speedOf = (who) => (member.get(who) ? spec.cast[who].speed : undefined) ?? voice.speed ?? 1;
  const takes = Object.fromEntries((spec.scenes ?? []).map((scene) => {
    const say = linesOf(scene), found = recorded[scene.id] ?? [];
    const usable = say.length && found.length === say.length && found.every((t, i) => t.say === say[i].say && t.seconds > 0 && /^[\w.-]+\.wav$/.test(t.file) && inside(takeDir, t.file));
    if (found.length && !usable) note(`recorded narration of scene "${scene.id}" does not match its words, so it is not carried over`);
    return [scene.id, usable ? found.map((t) => ({...t, recorded: true, phrases: recordedPhrases(t.cues), cues: t.cues ?? [{text: t.say, start: 0, end: t.seconds}]}))
      : say.map((line) => {
        const seconds = Math.max(0.6, words(line.say) / (WORDS_PER_SECOND * speedOf(line.who)));
        return {say: line.say, file: '', seconds, phrases: [], cues: [{text: line.say, start: 0, end: seconds}]};
      })];
  }));
  const timedSpec = {...spec, scenes: (spec.scenes ?? []).map((s) => ({...s, say: linesOf(s).map((l) => l.say), props: s.props ?? {}}))};
  const timeline = buildTimeline(timedSpec, {voice: '', scenes: takes}, fps, pacing);
  const allRecorded = Object.values(takes).flat().every((t) => t.recorded);

  const scenes = (spec.scenes ?? []).map((scene, index) => {
    const sceneId = makeId(scene.id);
    const timed = timeline.scenes[index];
    const duration = round(Math.min(3600, Math.max(1, timed.length / fps)));
    const lines = linesOf(scene).map((line, i) => ({...line, at: timed.lines[i].at / fps, take: timed.lines[i]}));
    const narration = lines.map((line, i) => {
      if (line.say.length > 2000) note(`a line in scene "${scene.id}" was cut at 2000 characters`);
      const speaker = member.get(line.who);
      return {id: `${sceneId}-n${i + 1}`, text: line.say.slice(0, 2000), phrases: line.take.phrases.slice(0, 200), ...(speaker ? {speakerId: speaker.id, ...(speaker.voiceId ? {voice: speaker.voiceId} : {}), ...(spec.cast[speaker.id].speed ? {speed: spec.cast[speaker.id].speed} : {})} : {}),
        // The legacy lead-in and gap between lines; the engine places each later line after the one before.
        ...(!i && line.at ? {at: round(line.at)} : {}), ...(i < lines.length - 1 && pacing.gapSeconds ? {pauseAfter: pacing.gapSeconds} : {})};
    });
    const audio = lines.map((line, i) => {
      if (!line.take.recorded) return undefined;
      const speaker = member.get(line.who);
      return {key: keep(path.join(takeDir, line.take.file), {rights: {status: 'owned', voiceType: 'synthetic', provider: 'kokoro', model: 'kokoro', voice: speaker?.voiceId ?? brief.narration.voice, aiGenerated: true,
        evidence: 'recorded by the built-in local voice for the legacy episode'}}), seconds: line.take.seconds, line: i};
    }).filter(Boolean);
    return {scene, sceneId, duration, lines, narration, timed, audio};
  });

  if (faithful) {
    note('captions are placed by the project engine, in the legacy phrases; without a recorded take each phrase gets its share of the line by length');
    if (engine !== 'none' && !allRecorded && scenes.some((s) => s.scene.template === 'dialogue')) note('mouths move in a plain pattern on lines without a recorded take');
  } else note('scene templates, backgrounds and animations are not reproduced, and text sits at the engine\'s default positions; review every scene');
  if (spoken && !allRecorded) note('scene lengths are estimated from the words until narration is recorded');
  if (scenes.some((s) => s.audio.length)) note('recorded takes are used as found and not checked against the current voice settings; listen to them');
  if (!faithful && scenes.some((s) => s.scene.dialogue?.some((l) => l.sprout !== undefined))) note('the growing sprout of dialogue scenes is not carried over');
  if (!faithful) for (const {scene} of scenes) if (scene.template === 'dialogue' && scene.props?.background && scene.props.background !== 'plain') note(`the "${scene.props.background}" background is not carried over`);

  // The legacy sound cues themselves: music, effects and environment sounds, with the render's own settings.
  const {audio: levels} = config();
  const defaults = {music: levels.music, musicVolume: levels.musicVolume, duckedVolume: levels.musicDuckedVolume, effectsVolume: levels.sfxVolume};
  const cuesFor = (settings) => soundtrack({episode: original.episode, take: spec.take, video: settings, timed: timeline.scenes}, defaults, fps).sounds.filter((s) => s.layer !== 'narration');
  let cues = [];
  try { cues = cuesFor(video ?? undefined); } catch (error) {
    note(`sound effects and environment sounds are not carried over: ${error.message}`);
    try { cues = cuesFor(video && {...video, audio: {...video.audio, effects: {enabled: false, volume: 0}}}); } catch (again) { note(`music is not carried over: ${again.message}`); }
  }
  const soundFile = (src) => {
    const generated = src.startsWith('shared/audio/');
    const full = generated ? inside(cache, src) : episodeFile(src);
    if (!full) {
      note(generated ? `sound "${src}" has not been generated yet, so it is not carried over; run "node scripts/sound.mjs" and import again` : `sound "${src}" was not found in the episode folder`);
      return undefined;
    }
    if (generated) return keep(full, {rights: {status: 'owned', evidence: 'generated from code by scripts/sound.mjs'}});
    const own = video?.audio.music.track;
    const license = own?.startsWith('file:') && src === `episodes/${original.episode}/${own.slice(5)}` ? video.audio.music.license : undefined;
    if (license) return keep(full, {rights: {status: 'licensed', license: license.license, creator: license.author, source: license.source, title: license.title, evidence: 'as written in the episode\'s project.json'}});
    note(`sound "${src}" has no recorded rights; record them before a final render`);
    return keep(full);
  };
  const tracks = cues.flatMap((cue) => {
    const key = soundFile(cue.src);
    if (!key) return [];
    const start = cue.from / fps;
    if (cue.music) {
      const {volume, duckedVolume, fadeInSeconds, fadeOutSeconds} = cue.music;
      return volume ? [{key, track: {id: makeId('music'), kind: 'music', start: 0, gainDb: decibels(volume), duckDb: Math.min(0, decibels(duckedVolume / volume)), fadeIn: round(fadeInSeconds), fadeOut: round(fadeOutSeconds), loop: true}}] : [];
    }
    if (typeof cue.volume !== 'function') return cue.volume ? [{key, track: {id: makeId(`sfx-${path.basename(cue.src, '.wav')}`), kind: 'sfx', start: round(start), gainDb: decibels(cue.volume), duckDb: 0}}] : [];
    // An environment sound changes level in steps: one stretch of the file for each.
    const scene = timeline.scenes.find((s) => cue.from >= s.from && cue.from < s.from + s.length);
    const end = scene.from + scene.length - cue.from;
    const stretches = [];
    for (let f = 0; f < end; f++) {
      const gain = cue.volume(f);
      if (stretches.at(-1)?.gain === gain) stretches.at(-1).to = f + 1; else stretches.push({gain, from: f, to: f + 1});
    }
    return stretches.filter((s) => s.gain > 0).map((s) => ({key, track: {id: makeId('ambience'), kind: 'ambience', start: round(start + s.from / fps), in: round(s.from / fps), duration: round((s.to - s.from) / fps), gainDb: decibels(s.gain), duckDb: 0}}));
  });
  if (tracks.length) note('music and effects are mixed by the project engine, which sets loudness and ducking ramps its own way; listen before approving');
  if (tracks.length && spoken && !allRecorded) note('sound effect times are estimates; check them once narration is recorded');

  /** The layers of a scene, built once the pictures have their asset ids. */
  const layersOf = ({scene, sceneId, duration, lines, timed}, assetIds) => {
    let n = 0;
    const layers = [];
    const add = (layer, from = 0, to = duration) => {
      const at = round(Math.min(Math.max(0, from), duration - 0.1));
      layers.push({id: `${sceneId}-l${++n}`, ...layer, ...(at ? {at} : {}), ...(to < duration - 0.05 ? {duration: round(Math.max(0.1, to - at))} : {})});
    };
    const picture = (file, from, to, extra = {}) => {
      const key = mediaKey(file);
      if (key && assetIds[key]) add({type: media.get(key).kind, assetId: assetIds[key], fit: 'contain', ...extra}, from, to);
    };
    const titled = (type, value, from, to, extra = {}) => {
      const text = plain(value);
      if (text.length > 500) note(`text in scene "${scene.id}" was cut at 500 characters`);
      if (text) add({type, text: text.slice(0, 500), ...extra}, from, to);
    };
    /** Seconds into the scene of a legacy moment, or `fallback` when the words are not there. */
    const when = (moment, fallback = 0) => {
      if (moment === undefined) return fallback;
      try { return momentFrame(timed, moment, fps) / fps; } catch { note(`a moment in scene "${scene.id}" could not be placed in time`); return fallback; }
    };
    const list = (values) => values.filter(Boolean).join('\n');
    const diagram = (items, from, to) => {
      if (items.length > 8) note(`only the first 8 boxes of a diagram in scene "${scene.id}" are shown`);
      if (items.length) add({type: 'diagram', items: items.slice(0, 8).map(plain)}, from, to);
    };
    const sides = (given = [], from, to) => {
      if (given.length > 3) note(`only the first 3 sides of a comparison in scene "${scene.id}" are carried over`);
      const shown = given.slice(0, 3), share = round(0.84 / Math.max(1, shown.length));
      for (const [i, side] of shown.entries()) {
        const stacked = {box: {x: 0.08, y: round(0.2 + i * share * 0.7), w: 0.84, h: round(share * 0.66)}};
        titled('callout', list([side.label, ...(side.points ?? []).map((p) => `• ${p}`), side.code]), when(side.at, from), to,
          {box: {x: round(0.08 + i * share), y: 0.28, w: round(share - 0.02), h: 0.46}, formats: {portrait: stacked, vertical: stacked, square: stacked}});
      }
    };
    const code = (spec, from, to) => {
      titled('text', spec?.code, from, to, {style: {align: 'left'}});
      note('code is shown as plain text, without highlighting');
    };
    const remark = (value, from, to) => { if (value?.text) titled('callout', value.text, when(value.at, from), to); };

    /** What one story view says, apart from its heading. */
    const view = (beat, from, to) => {
      const known = VIEWS[beat.view];
      const extra = Object.keys(beat).filter((k) => !['at', 'view', 'heading', 'badge', ...(known ?? [])].includes(k));
      if (extra.length) note(`scene "${scene.id}": the ${beat.view} view settings ${extra.join(', ')} are not carried over`);
      if (beat.view === 'headline') { titled('text', list([beat.big, beat.sub]), from, to); remark(beat.small, from, to); }
      else if (beat.view === 'tree') {
        titled('text', list((beat.rows ?? []).map((r) => `${'   '.repeat(r.depth ?? 0)}${r.label}${r.detail ? ` (${r.detail})` : ''}`)), from, to, {style: {align: 'left'}});
        remark(beat.note, from, to);
      } else if (beat.view === 'compare') sides(beat.sides, from, to);
      else if (beat.view === 'map') {
        const names = new Map((beat.nodes ?? []).map((x) => [x.id, x.label]));
        diagram((beat.nodes ?? []).map((x) => x.label), from, to);
        titled('text', list((beat.nodes ?? []).map((x) => (x.detail ? `${x.label}: ${x.detail}` : ''))), from, to);
        for (const m of beat.messages ?? []) titled('lowerThird', `${names.get(m.from) ?? m.from} → ${names.get(m.to) ?? m.to}: ${m.label}`, when(m.at, from), to);
        for (const a of beat.active ?? []) if (a.detail) titled('callout', `${names.get(a.node) ?? a.node}: ${a.detail}`, when(a.at, from), when(a.until, to));
        if (beat.code) code(beat.code, from, to);
        remark(beat.banner, from, to);
        remark(beat.note, from, to);
      } else if (beat.view === 'transform') {
        diagram([beat.input, beat.fn, beat.output], from, to);
        if (beat.outside) titled('callout', list([beat.outside.label, beat.outside.detail]), when(beat.cues?.outside, from), to);
      } else if (beat.view === 'code') { code(beat.code, from, to); remark(beat.note, from, to); }
      else if (beat.view === 'app') {
        const shots = beat.shots ?? [], starts = shots.map((s) => when(s.at, from));
        for (const [i, shot] of shots.entries()) {
          picture(shot.file, starts[i], starts[i + 1] ?? to);
          if (shot.chip) titled('lowerThird', shot.chip, starts[i], starts[i + 1] ?? to);
        }
        remark(beat.stamp, from, to);
      } else if (beat.view === 'media') {
        for (const l of beat.layers ?? []) {
          const framed = {...(l.box ? {box: l.box} : {}), ...(l.crop ? {crop: l.crop} : {}), fit: l.fit ?? 'contain', ...(l.kind === 'video' && l.startAt ? {in: l.startAt} : {}),
            ...(l.portrait ? {formats: {portrait: l.portrait, vertical: l.portrait}} : {})};
          picture(l.file, when(l.at, from), when(l.until, to), framed);
        }
      } else if (beat.view === 'video') picture(beat.file, from, to, {...(beat.startAt ? {in: beat.startAt} : {}), ...(beat.wide ? {formats: {landscape: {crop: beat.wide}}} : {})});
      else {
        note(`scene "${scene.id}": the ${beat.view} view is not carried over apart from its pictures`);
        for (const file of new Set(filesIn(beat))) picture(file, from, to);
      }
    };

    const props = scene.props ?? {};
    if (scene.template === 'story') {
      const beats = props.beats ?? [];
      const times = [];
      for (const [i, beat] of beats.entries()) times.push(Math.min(duration - 0.1, Math.max(times[i - 1] ?? 0, when(beat.at, times[i - 1] ?? 0))));
      for (const [i, beat] of beats.entries()) {
        const from = i ? times[i] : 0, to = Math.max(from + 0.1, times[i + 1] ?? duration);
        titled('title', beat.heading, from, to);
        view(beat, from, to);
        if (beat.badge) titled('lowerThird', beat.badge, from, to);
      }
    } else {
      const known = TEMPLATES[scene.template] ?? [];
      const extra = Object.keys(props).filter((k) => !['title', 'heading', 'background', 'order', 'environmentSounds', ...known].includes(k));
      if (scene.template !== 'dialogue' && extra.length) note(`scene "${scene.id}": the ${scene.template} settings ${extra.join(', ')} are not carried over apart from their pictures`);
      for (const file of new Set(filesIn(props))) picture(file);
      titled('title', props.title ?? props.heading ?? (scene.template === 'closing' ? props.headline : undefined));
      if (scene.template === 'closing') titled('text', props.takeaway);
      if (scene.template === 'compare') sides(props.sides, 0, duration);
      if (scene.template === 'code' && props.code) code(props, 0, duration);
      if (scene.template === 'architecture') {
        diagram((props.nodes ?? []).map((x) => x.label), 0, duration);
        titled('text', list(props.messages ?? []), 0, duration);
      }
    }
    if (scene.badge) titled('lowerThird', scene.badge);
    if (scene.dialogue) {
      const everyone = props.order ?? cast.map((c) => c.id);
      const states = scene.dialogue.map((_, i) => stateAt(scene.dialogue, everyone, i).state);
      const order = everyone.filter((id) => member.get(id)?.rig);
      for (const [i, id] of order.entries()) {
        const w = Math.min(0.4, 0.9 / order.length);
        const box = {x: round((i + 0.5) / order.length - w / 2), y: 0.3, w: round(w), h: 0.55};
        // One layer for each stretch with the same face and pose.
        const stretches = [];
        for (const [k, state] of states.entries()) {
          const {expression, pose} = state[id];
          const last = stretches.at(-1);
          if (!last || last.expression !== expression || last.pose !== pose) stretches.push({expression, pose, from: k ? lines[k].at : 0});
          if (i >= order.length / 2 && order.length > 1 && pose !== 'rest') note('figures on the right are not mirrored, so their poses face the other way');
        }
        for (const [k, {from, ...look}] of stretches.entries()) add({type: 'character', actorId: id, box, ...look}, from, stretches[k + 1]?.from ?? duration);
      }
    }
    return layers;
  };

  const transition = video?.transition ?? 'zoom';
  const style = {colors: {...video?.style?.colors, ...spec.style?.colors}, typography: {...video?.style?.typography, ...spec.style?.typography}, background: video?.style?.background ?? 'grid'};
  // The legacy bar runs from the episode's blue to its cyan.
  const barColour = (name) => [style.colors[name], config().colors[name]].find(isColor);
  brief.progressBar = {from: barColour('blue'), to: barColour('cyan')};

  /** The settings with each phrase from the narration turned into [line, fraction], which survives a changed word. */
  const settled = (value, scene, timed, key, inCues = false) => {
    const moment = inCues || key === 'at' || key === 'until' || (scene.template === 'finale' && (key === 'turn' || key === 'press'));
    if (moment && (typeof value === 'string' || (Array.isArray(value) && typeof value[0] === 'string'))) {
      const what = typeof value === 'string' ? value : value[0];
      const i = timed.lines.findIndex((l) => l.cues.map((c) => c.text).join(' ').includes(what));
      if (i < 0) { note(`a moment in scene "${scene.id}" could not be placed in time`); return [0, 0]; }
      return [i, (momentFrame(timed, value, fps) - timed.lines[i].at) / timed.lines[i].frames];
    }
    if (Array.isArray(value)) return value.map((v) => settled(v, scene, timed));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, settled(v, scene, timed, k, key === 'cues')]));
  };

  /** One layer that the scene's own legacy template draws, or nothing when a picture it needs is missing. */
  const legacyLayer = ({scene, sceneId, lines, timed}, index, assetIds) => {
    const {environmentSounds, ...given} = scene.props ?? {};
    const props = settled(given, scene, timed);
    let missing = false;
    for (const slot of pictureSlots(scene.template, props)) {
      const key = mediaKey(String(slot.file));
      if (!key || (assetIds && !assetIds[key])) { missing = true; continue; }
      // A player addresses files without their endings, so what a layer holds is written down.
      if (media.get(key).kind === 'video' && 'fit' in slot) slot.kind = 'video';
      slot.file = `${ASSET_REF}${assetIds?.[key]}`;
    }
    if (missing) { if (assetIds) note(`scene "${scene.id}": a picture it needs is missing, so it is converted to plain layers instead`); return undefined; }
    return {id: `${sceneId}-legacy`.slice(0, 64), type: 'legacy', legacy: {
      template: scene.template, props, transition, first: index === 0, voiced: engine !== 'none',
      ...(scene.badge ? {badge: scene.badge} : {}),
      ...(scene.dialogue ? {dialogue: scene.dialogue, cast: spec.cast} : {}),
      style,
      takes: lines.map(({say, take}) => ({say: say.slice(0, 2000), seconds: take.seconds, cues: take.cues, ...(take.mouth ? {mouth: take.mouth, mouthRate: take.mouthRate} : {})})),
    }};
  };

  // Listing the pictures before they are imported needs one pass with no ids.
  for (const [i, entry] of scenes.entries()) if (!faithful || !legacyLayer(entry, i)) layersOf(entry, {});

  const sourcesFile = path.join(dir, 'sources.json');
  const sources = existsSync(sourcesFile) ? readJson(sourcesFile).sources ?? [] : [];
  const claims = sources.flatMap((s) => (s.claims ?? []).map((text) => ({text, from: s.url, evidence: []})));
  if (claims.length) note('sources are listed as claims to check: give research_check each source\'s text and a quote before calling them supported');

  return {
    name: String(project.title ?? original.episode).slice(0, 120),
    brief,
    media: [...media.values()],
    sources: sources.map(({title, url, publisher, accessed}) => ({title, url, publisher, accessed})),
    unmapped: () => [...unmapped],
    build: (assetIds = {}) => [
      ...(cast.length ? [{op: 'setCast', cast}] : []),
      ...scenes.map((entry, i) => [entry, i, faithful && legacyLayer(entry, i, assetIds)]).map(([entry, i, whole]) => ({op: 'addScene', scene: {
        id: entry.sceneId, duration: entry.duration, layers: whole ? [whole] : layersOf(entry, assetIds),
        narration: entry.narration.map((line, k) => {
          const take = entry.audio.find((a) => a.line === k);
          return take && assetIds[take.key] ? {...line, assetId: assetIds[take.key], seconds: take.seconds} : line;
        }),
        ...(!whole && i && TRANSITIONS.includes(transition) && transition !== 'cut' ? {transitionIn: {type: transition, seconds: 0.25}} : {}),
      }})),
      ...tracks.filter((t) => assetIds[t.key]).map(({key, track}) => ({op: 'addTrack', track: {...track, assetId: assetIds[key]}})),
      ...(claims.length ? [{op: 'setResearch', research: {sources: [], claims}}] : []),
    ],
  };
};
