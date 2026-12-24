// An episode's sound (src/studio/soundtrack.ts, the list the composition plays) as a mix plan, so episodes are mixed
// by the same core as timeline projects (ffmpeg-mix.mjs). Levels follow the episode renderer frame for frame.
import {source} from '../ts.mjs';

const {soundtrack} = await source('studio/soundtrack.ts');

const KIND = {narration: 'narration', music: 'music', effects: 'sfx'};

/** `props` are the episode's input props; `audio` is the `audio` part of config/studio.json. Asset ids are public paths. */
export const planSoundtrack = (props, timed, frames, {fps, audio}) => {
  const {sounds, speaking} = soundtrack({...props, timed}, {music: audio.music, musicVolume: audio.musicVolume, duckedVolume: audio.musicDuckedVolume, effectsVolume: audio.sfxVolume}, fps);
  const duration = frames / fps;
  const tracks = sounds.map((s, i) => {
    let curve;
    if (s.music) {
      // The same ramps as musicVolume() in src/studio/profile.ts: 10 frames down, 14 back up.
      curve = {type: 'music', fps, frames, spans: speaking, attack: 10, release: 14, volume: s.music.volume, ducked: s.music.duckedVolume,
        fadeIn: Math.round(s.music.fadeInSeconds * fps), fadeOut: Math.round(s.music.fadeOutSeconds * fps)};
    } else {
      const steps = [];
      const length = typeof s.volume === 'function' ? Math.max(1, Math.ceil(frames - s.from)) : 1;
      for (let f = 0; f < length; f++) {
        const gain = typeof s.volume === 'function' ? s.volume(f) : s.volume;
        if (gain !== steps.at(-1)?.[1]) steps.push([f, gain]);
      }
      curve = {type: 'steps', fps, steps};
    }
    return {kind: KIND[s.layer], id: `${s.key}#${i}`, assetId: s.src, start: s.from / fps, end: duration, in: 0, loop: !!s.music, curve};
  });
  return {duration, processing: {}, targetLufs: -16, truePeakDb: -1, duckDb: 0, attack: 0, release: 0, speech: [], narration: [], tracks, warnings: []};
};
