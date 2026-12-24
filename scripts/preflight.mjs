// Read-only, after audio preparation. Usage: node scripts/preflight.mjs <episode folder>
import {realpathSync, statSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {resolve} from './lib/creative.mjs';
import {config, loadEpisode, publicDir, readJson} from './lib/studio.mjs';
import {validate} from './validate.mjs';
import {source} from '../engine/ts.mjs';

const {buildTimeline, momentFrame} = await source('studio/timeline.ts');
const {soundtrack} = await source('studio/soundtrack.ts');

const manualChecks = [
  'Watch each format for readable text, caption clearance, framing and pacing.',
  'Listen on headphones for clear narration, natural cue timing, level changes, clicks and distortion.',
];

// Only episode media has both a source and a prepared copy. Code filenames are display labels.
function checkMedia(scene, asset) {
  const p = scene.props ?? {};
  const shots = items => {
    if (!items?.length) asset(undefined);
    for (const shot of items ?? []) asset(shot.file);
  };
  if (scene.template === 'recording') asset(p.file);
  if (scene.template === 'appdemo') shots(p.shots);
  if (scene.template === 'story') for (const beat of p.beats ?? []) {
    if (beat.view === 'app') shots(beat.shots);
    if (beat.view === 'video') asset(beat.file);
    if (beat.view === 'media') shots(beat.layers);
  }
}

function checkCues(scene, fps, frames, fail) {
  const p = scene.props ?? {};
  const cue = at => {
    const phrase = x => typeof x === 'string' && !!x.trim();
    const pair = Array.isArray(at) && at.length === 2 && Number.isFinite(at[1]);
    // Silent scenes use [0, fraction] against the scene duration.
    const line = pair && Number.isInteger(at[0]) && at[0] >= 0 && at[0] < Math.max(1, scene.lines.length);
    if (!(phrase(at) || (pair && (phrase(at[0]) || (line && at[1] >= 0 && at[1] <= 1))))) {
      return fail(`missing or invalid cue ${JSON.stringify(at)}`);
    }
    try {
      const frame = momentFrame(scene, at, fps);
      if (!Number.isInteger(frame) || frame < 0 || frame >= scene.length) fail(`cue ${JSON.stringify(at)} outside scene`);
    } catch (e) { fail(e.message); }
  };
  for (const [i, line] of scene.lines.entries()) {
    if (!(line.seconds > 0 && Number.isFinite(line.seconds)) || !Array.isArray(line.cues) || !line.cues.length) {
      fail(`line ${i} needs duration and narration cues`);
      continue;
    }
    let previous = 0;
    for (const c of line.cues) {
      // Captions may linger beyond speech, but never beyond the episode.
      if (!c.text?.trim() || !Number.isFinite(c.start) || !Number.isFinite(c.end) || c.start < previous ||
          c.start >= line.seconds || c.end <= c.start || scene.from + line.at + c.end * fps > frames + 0.5) {
        fail(`line ${i} has invalid or out-of-range narration cue ${JSON.stringify(c)}`);
      }
      previous = c.end;
    }
  }
  if (scene.template === 'finale') { cue(p.turn); cue(p.press); }
  if (scene.template === 'hook') cue([0, p.turn]);
  if (scene.template === 'exchange') for (const key of ['send', 'check', 'reply']) cue(p.moments?.[key]);
  if (scene.template === 'code') for (const step of p.steps ?? []) cue([0, step.at]);
  if (scene.template === 'appdemo') {
    for (const item of [...p.shots.slice(1), ...p.flow, ...p.panels]) cue(item.at);
    if (p.click) cue(p.click.at);
    if (p.busy) { cue(p.busy.from); cue(p.busy.to); }
  }
  if (scene.template !== 'story') return;
  for (const beat of p.beats ?? []) {
    cue(beat.at);
    if (beat.view === 'transform') for (const key of ['fn', 'output', 'outside']) cue(beat.cues?.[key]);
    for (const item of [beat.note, beat.small, beat.click, beat.stamp, beat.banner]) if (item) cue(item.at);
    for (const item of [...(beat.messages ?? []), ...(beat.active ?? []), ...(beat.rings ?? []),
      ...(beat.code?.steps ?? []), ...(beat.shots ?? []).slice(1)]) {
      cue(item.at);
      if (item.until !== undefined) cue(item.until);
    }
    for (const camera of [beat.camera, beat.wideCamera, beat.portraitCamera]) {
      camera?.forEach((move, i) => { if (i > 0 || move.at !== undefined) cue(move.at); });
    }
    for (const item of [...(beat.sides ?? []), ...(beat.layers ?? [])]) {
      if (item.at !== undefined) cue(item.at);
      if (item.until !== undefined) cue(item.until);
    }
  }
}

export function preflight(folder) {
  const review = [...manualChecks];
  const failures = new Set();
  const fail = message => failures.add(message);
  try {
    // A word-count estimate is editorial guidance. Use prepared frames for timing.
    for (const problem of validate(folder).problems) {
      if (problem.startsWith('script is about ')) review.push('Review the duration estimate. ' + problem);
      else fail(problem);
    }
    const episode = loadEpisode(folder);
    const {spec, video} = resolve(episode);
    const {output: {fps}, animation, audio} = config();
    const prefix = `episodes/${spec.episode}/`;
    const cache = publicDir();
    const requireFile = (root, file) => {
      try {
        if (typeof file !== 'string' || file.split(/[\\/]/).includes('..')) throw Error();
        const target = realpathSync(path.resolve(root, file));
        const rel = path.relative(realpathSync(root), target);
        const stat = statSync(target);
        if (path.isAbsolute(rel) || rel.startsWith('..' + path.sep) || !stat.isFile() || !stat.size) throw Error();
        return target;
      } catch {
        fail(`Missing, empty or invalid ${root === cache ? 'prepared file' : 'source asset'}: ${file}`);
      }
    };
    const asset = file => {
      const local = typeof file === 'string' && file.startsWith(prefix) && file.slice(prefix.length);
      if (!local || !/^(assets|captures)\//.test(local)) return fail(`Invalid episode asset: ${file}`);
      requireFile(episode.dir, local);
      requireFile(cache, file);
    };
    for (const scene of spec.scenes) {
      checkMedia(scene, asset);
      if (video?.audio.effects.enabled === false && scene.props?.environmentSounds?.length) {
        review.push(`Scene ${scene.id} has environmental tracks with effects disabled. Confirm silence is intentional.`);
      }
    }
    const spoken = spec.scenes.some(s => s.say?.length);
    const manifest = spoken && requireFile(cache, prefix + spec.take + '/narration.json');
    if (spoken && !manifest) return {failures: [...failures], review};
    const narration = spoken ? readJson(manifest) : {scenes: {}};
    const {scenes, frames} = buildTimeline(spec, narration, fps, {...animation, ...video?.pacing});
    if (!Number.isInteger(frames) || frames <= 0) fail('Invalid episode duration');
    for (const scene of scenes) {
      if (!(scene.length > 0)) fail(`Invalid duration for ${scene.id}`);
      for (const line of scene.lines) {
        if (!line.file || typeof line.file !== 'string') fail(`Scene ${scene.id} needs a narration file`);
        else requireFile(cache, prefix + spec.take + '/' + line.file);
      }
      checkCues(scene, fps, frames, message => fail(`Scene ${scene.id}: ${message}`));
    }
    const {sounds} = soundtrack({...spec, video, timed: scenes}, {
      music: audio.music, musicVolume: audio.musicVolume, duckedVolume: audio.musicDuckedVolume, effectsVolume: audio.sfxVolume,
    }, fps);
    for (const sound of sounds) {
      if (!Number.isFinite(sound.from) || sound.from < 0 || sound.from >= frames) fail(`Audio cue outside episode: ${sound.key}`);
      if (sound.layer === 'narration') continue;
      if (sound.src.startsWith(prefix + 'assets/')) asset(sound.src);
      else requireFile(cache, sound.src);
    }
  } catch (e) { fail(e.message); }
  return {failures: [...failures], review};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {failures, review} = preflight(process.argv[2]);
  console.log('Technical preflight');
  console.log(failures.length ? failures.map(f => 'FAIL ' + f).join('\n') : 'PASS');
  console.log('Creative review pending');
  for (const item of review) console.log('- ' + item);
  process.exitCode = failures.length ? 1 : 0;
}
