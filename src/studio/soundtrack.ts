// Every sound in a video and when it plays. Used by the video itself and by scripts/lib/mix.mjs, so both agree.
import {MESSAGE_FRAMES, type Beat} from '../story/types.ts';
import {musicFile, type Music, type Video} from './profile.ts';
import {momentFrame, type Moment, type TimedScene} from './timeline.ts';

export const PACKET_FRAMES = 30;

export type Sound = {key: string; layer: 'narration' | 'music' | 'effects'; src: string; from: number; volume: number; music?: Music};
type Defaults = {music: boolean; musicVolume: number; duckedVolume: number; effectsVolume: number};

export const soundtrack = ({episode, take, video, timed}: {episode: string; take: string; video?: Video; timed: TimedScene[]}, defaults: Defaults, fps: number) => {
  // Without a profile the sound is what it always was: music on, effects on.
  const music = video?.audio.music ?? {enabled: defaults.music, track: 'calm', volume: defaults.musicVolume, duckedVolume: defaults.duckedVolume, fadeInSeconds: 20 / fps, fadeOutSeconds: 40 / fps};
  const effects = video?.audio.effects ?? {enabled: true, volume: defaults.effectsVolume};
  const speaking = timed.flatMap((s) => s.lines.map((l) => [s.from + l.at, s.from + l.at + l.frames]));
  const sounds: Sound[] = [];
  // A video nobody speaks in has no sound at all.
  if (!speaking.length) return {sounds, speaking};
  for (const s of timed) for (const l of s.lines) sounds.push({key: l.file, layer: 'narration', src: `episodes/${episode}/${take}/${l.file}`, from: s.from + l.at, volume: 1});
  if (music.enabled) sounds.push({key: 'music', layer: 'music', src: musicFile(episode, music.track), from: 0, volume: 1, music});
  if (effects.enabled) {
    for (const s of timed.slice(1)) sounds.push({key: s.id, layer: 'effects', src: 'shared/audio/whoosh.wav', from: Math.max(0, s.from - fps * 0.2), volume: effects.volume});
    for (const s of timed) for (const [i, [at, file]] of soundsFor(s, fps).entries()) sounds.push({key: `${s.id}-${i}`, layer: 'effects', src: `shared/audio/${file}.wav`, from: s.from + at, volume: effects.volume});
  }
  return {sounds, speaking};
};

// Sound effects that belong to a template's animation moments.
const soundsFor = (scene: TimedScene, fps: number): [number, string][] => {
  const at = (m: Moment) => momentFrame(scene, m, fps);
  if (scene.template === 'story') {
    // Effects only for things that happen on screen: messages leaving and arriving, taps, and payoffs.
    return (scene.props.beats as Beat[]).flatMap((beat, i): [number, string][] => {
      const start = i === 0 ? 0 : at(beat.at);
      if (beat.view === 'map') {
        return (beat.messages ?? []).flatMap((m): [number, string][] => {
          const sent = Math.max(start + 8, at(m.at));
          return [[sent, 'send'], [sent + MESSAGE_FRAMES, 'pop']];
        });
      }
      if (beat.view === 'app') {
        return [...(beat.click ? [[at(beat.click.at), 'pop'] as [number, string]] : []), ...(beat.stamp ? [[at(beat.stamp.at), 'chime'] as [number, string]] : []), ...beat.shots.slice(1).filter((s) => s.chip).map((s): [number, string] => [at(s.at!), 'pop'])];
      }
      return beat.view === 'transform' ? [[at(beat.cues.output), 'chime']] : [];
    });
  }
  if (scene.template === 'finale') return [[at(scene.props.turn), 'whoosh'], [at(scene.props.press), 'chime']];
  const cue = ([line, fraction]: [number, number]) => {
    const l = scene.lines[line];
    return Math.round(l.at + l.frames * fraction);
  };
  if (scene.template === 'hook') return [[cue([0, scene.props.turn]), 'pop'], [cue([0, scene.props.turn]) + 56, 'pop']];
  if (scene.template === 'exchange') {
    const m = scene.props.moments;
    return [[cue(m.send), 'send'], [cue(m.send) + 34, 'pop'], [cue(m.reply), 'send'], [cue(m.reply) + 34, 'chime']];
  }
  if (scene.template === 'appdemo') {
    const {flow, click} = scene.props;
    const sends = flow.flatMap((f: any): [number, string][] => [[cue(f.at), 'send'], [cue(f.at) + PACKET_FRAMES, f.from === 'app' ? 'pop' : 'chime']]);
    return click ? [...sends, [cue(click.at), 'pop']] : sends;
  }
  return [];
};
