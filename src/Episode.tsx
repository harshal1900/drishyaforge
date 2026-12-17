import {useContext} from 'react';
import {AbsoluteFill, Audio, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig, type CalculateMetadataFunction} from 'remotion';
import {Background} from './studio/Background';
import {clamp, SceneContext} from './studio/motion';
import {Subtitles} from './studio/Subtitles';
import {Pill} from './studio/Text';
import {animation, audio, brand, colors, output, type, useLayout} from './studio/theme';
import {buildTimeline, momentFrame, type Moment, type Part, type Spec, type TimedScene} from './studio/timeline';
import {MESSAGE_FRAMES, type Beat} from './story/types';
import {Story} from './story/Story';
import {Finale} from './templates/Finale';
import {AppDemo, PACKET_FRAMES, Recording} from './templates/AppDemo';
import {Exchange} from './templates/Exchange';
import {Architecture, Closing, CodeWalkthrough, Compare} from './templates/Generic';
import {Hook} from './templates/Hook';
import {Dialogue} from './templates/Dialogue';
import type {Cast} from './studio/dialogue';
import {musicFile, musicVolume, type Video} from './studio/profile';
import {VideoContext} from './studio/video';

// Every scene of every video picks one of these templates by name.
const templates: Record<string, React.ComponentType<any>> = {
  hook: Hook, exchange: Exchange, compare: Compare, code: CodeWalkthrough, architecture: Architecture, closing: Closing,
  appdemo: AppDemo, recording: Recording, story: Story, finale: Finale, dialogue: Dialogue,
};

/** `stem` renders one audio layer on its own, for the separate tracks. */
export type EpisodeProps = Spec & {
  /** Per-episode look, laid over config/studio.json. */
  style?: {colors?: Record<string, string>; typography?: Record<string, string | number>};
 /** Added by scripts/lib/creative.mjs when the episode uses a profile or a cast. */
  video?: Video; cast?: Cast;
  /** Added by scripts/chunks.mjs, which renders one scene at a time. */
  part?: Part;
  timed?: TimedScene[]; stem?: 'narration' | 'music' | 'effects'};

export const episodeMetadata: CalculateMetadataFunction<EpisodeProps> = async ({props}) => {
  const spoken = props.scenes.some((s) => s.say?.length);
  const narration = spoken
    ? await fetch(staticFile(`episodes/${props.episode}/${props.take}/narration.json`)).then((r) => r.json())
    : {voice: '', scenes: {}};
  const {scenes, frames} = buildTimeline(props, narration, output.fps, {...animation, ...props.video?.pacing}, props.part);
  return {durationInFrames: frames, props: {...props, timed: scenes}};
};

const Scene = ({scene, part}: {scene: TimedScene; part?: Part}) => {
  const frame = useCurrentFrame();
  const t = animation.transitionFrames;
  const {video} = useContext(VideoContext);
  const kind = video?.transition ?? 'zoom';
  const enter = (scene.from === 0 && (part?.first ?? true)) || kind === 'cut' ? 1 : interpolate(frame, [0, t], [0, 1], clamp);
  const leave = kind === 'cut' ? 0 : interpolate(frame, [scene.length - t, scene.length], [0, 1], clamp);
  const {durationInFrames} = useVideoConfig();
  // Note: inside a Sequence this duration is the scene's own, so no scene fades out. Changing it would alter existing videos.
  const last = scene.from + scene.length >= durationInFrames;
  const Visual = templates[scene.template];
  if (!Visual) throw new Error(`Unknown template "${scene.template}". Available: ${Object.keys(templates).join(', ')}`);
  return (
    <SceneContext.Provider value={scene}>
      <AbsoluteFill style={{opacity: Math.min(enter, last ? 1 : 1 - leave), transform: kind === 'zoom' ? `scale(${1 + (1 - enter) * 0.035 - (last ? 0 : leave) * 0.025})` : kind === 'slide' ? `translateX(${(1 - enter) * 80 - (last ? 0 : leave) * 80}px)` : undefined}}>
        <Visual {...scene.props} />
      </AbsoluteFill>
      <SceneBadge scene={scene} />
      {video?.captions.enabled !== false && <Subtitles />}
    </SceneContext.Provider>
  );
};

// A view inside a story may say something different about what is real.
const SceneBadge = ({scene}: {scene: TimedScene}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const beats: Beat[] = scene.template === 'story' ? scene.props.beats : [];
  const beat = [...beats].reverse().find((b, i) => i === beats.length - 1 || frame >= momentFrame(scene, b.at, fps));
  const text = beat?.badge ?? scene.badge;
  return text ? <Badge text={text} /> : null;
};

const Badge = ({text}: {text: string}) => {
  const {margin} = useLayout();
  return <div style={{position: 'absolute', right: margin, top: 34}}><Pill accent="amber">{text}</Pill></div>;
};

export const Episode = ({timed = [], episode, take, stem, style, video, cast, part}: EpisodeProps) => {
  // One render shows one episode, so its look can simply replace the defaults.
  Object.assign(colors, video?.style.colors, style?.colors);
  Object.assign(type, video?.style.typography, style?.typography);
  // Without a profile the sound is what it always was: music on, effects on.
  const music = video?.audio.music ?? {enabled: audio.music, track: 'calm', volume: audio.musicVolume, duckedVolume: audio.musicDuckedVolume, fadeInSeconds: 20 / output.fps, fadeOutSeconds: 40 / output.fps};
  const effects = video?.audio.effects ?? {enabled: true, volume: audio.sfxVolume};
  const plays = (layer: EpisodeProps['stem']) => !stem || stem === layer;
  const frame = useCurrentFrame();
  const {durationInFrames, fps} = useVideoConfig();
  const {margin, portrait, width} = useLayout();
  const speaking = timed.flatMap((s) => s.lines.map((l) => [s.from + l.at, s.from + l.at + l.frames]));
  const narrated = speaking.length > 0;
  return (
    <VideoContext.Provider value={{video, cast}}>
    <AbsoluteFill style={{color: colors.text, fontFamily: type.body, background: colors.background}}>
      <Background plain={video?.style.background === 'plain'} />
      {!portrait && <div style={{position: 'absolute', left: margin, top: 42, fontSize: type.minSize, fontWeight: 600, color: colors.muted, letterSpacing: 1}}>{brand.series}</div>}
      {timed.map((scene) => (
        <Sequence key={scene.id} from={scene.from} durationInFrames={scene.length}>
          <Scene scene={scene} part={part} />
        </Sequence>
      ))}
      {!part && <div style={{position: 'absolute', left: 0, bottom: 0, height: 7, width: (width * frame) / durationInFrames, background: `linear-gradient(90deg, ${colors.blue}, ${colors.cyan})`}} />}
      {narrated && plays('narration') && timed.map((s) => s.lines.map((l) => (
        <Sequence key={l.file} from={s.from + l.at}>
          <Audio src={staticFile(`episodes/${episode}/${take}/${l.file}`)} />
        </Sequence>
      )))}
      {narrated && plays('music') && music.enabled && <Audio src={staticFile(musicFile(episode, music.track))} volume={(f) => musicVolume(f, speaking, durationInFrames, fps, music)} loop />}
      {narrated && plays('effects') && effects.enabled && timed.slice(1).map((s) => (
        <Sequence key={s.id} from={Math.max(0, s.from - fps * 0.2)}>
          <Audio src={staticFile('shared/audio/whoosh.wav')} volume={effects.volume} />
        </Sequence>
      ))}
      {narrated && plays('effects') && effects.enabled && timed.flatMap((s) => soundsFor(s, fps).map(([at, file], i) => (
        <Sequence key={`${s.id}-${i}`} from={s.from + at}>
          <Audio src={staticFile(`shared/audio/${file}.wav`)} volume={effects.volume} />
        </Sequence>
      )))}
    </AbsoluteFill>
    </VideoContext.Provider>
  );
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
