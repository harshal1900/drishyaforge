import {useContext} from 'react';
import {AbsoluteFill, Audio, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig, type CalculateMetadataFunction} from 'remotion';
import {Background} from './studio/Background';
import {clamp, SceneContext} from './studio/motion';
import {Subtitles} from './studio/Subtitles';
import {Pill} from './studio/Text';
import {animation, audio, brand, colors, output, type, useLayout} from './studio/theme';
import {buildTimeline, momentFrame, type Part, type Spec, type TimedScene} from './studio/timeline';
import type {Beat} from './story/types';
import {Story} from './story/Story';
import {Finale} from './templates/Finale';
import {AppDemo, Recording} from './templates/AppDemo';
import {Exchange} from './templates/Exchange';
import {Architecture, Closing, CodeWalkthrough, Compare} from './templates/Generic';
import {Hook} from './templates/Hook';
import {Dialogue} from './templates/Dialogue';
import type {Cast} from './studio/dialogue';
import {musicVolume, type Video} from './studio/profile';
import {soundtrack} from './studio/soundtrack';
import {VideoContext} from './studio/video';

// Every scene of every video picks one of these templates by name.
export const templates: Record<string, React.ComponentType<any>> = {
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

/** How a scene arrives and leaves. `first` opens the whole video and `last` closes it; neither is animated. */
export const sceneMotion = (frame: number, length: number, kind: string, first: boolean, last: boolean) => {
  const t = animation.transitionFrames;
  const enter = first || kind === 'cut' ? 1 : interpolate(frame, [0, t], [0, 1], clamp);
  const leave = kind === 'cut' ? 0 : interpolate(frame, [length - t, length], [0, 1], clamp);
  return {opacity: Math.min(enter, last ? 1 : 1 - leave), transform: kind === 'zoom' ? `scale(${1 + (1 - enter) * 0.035 - (last ? 0 : leave) * 0.025})` : kind === 'slide' ? `translateX(${(1 - enter) * 80 - (last ? 0 : leave) * 80}px)` : undefined};
};

const Scene = ({scene, part}: {scene: TimedScene; part?: Part}) => {
  const frame = useCurrentFrame();
  const {video} = useContext(VideoContext);
  const kind = video?.transition ?? 'zoom';
  const {durationInFrames} = useVideoConfig();
  // Note: inside a Sequence this duration is the scene's own, so no scene fades out. Changing it would alter existing videos.
  const last = scene.from + scene.length >= durationInFrames;
  const Visual = templates[scene.template];
  if (!Visual) throw new Error(`Unknown template "${scene.template}". Available: ${Object.keys(templates).join(', ')}`);
  return (
    <SceneContext.Provider value={scene}>
      <AbsoluteFill style={sceneMotion(frame, scene.length, kind, scene.from === 0 && (part?.first ?? true), last)}>
        <Visual {...scene.props} />
      </AbsoluteFill>
      <SceneBadge scene={scene} />
      {video?.captions.enabled !== false && <Subtitles />}
    </SceneContext.Provider>
  );
};

// A view inside a story may say something different about what is real.
export const SceneBadge = ({scene}: {scene: TimedScene}) => {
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
  const plays = (layer: EpisodeProps['stem']) => !stem || stem === layer;
  const frame = useCurrentFrame();
  const {durationInFrames, fps} = useVideoConfig();
  const {margin, portrait, width} = useLayout();
  const {sounds, speaking} = soundtrack({episode, take, video, timed}, {music: audio.music, musicVolume: audio.musicVolume, duckedVolume: audio.musicDuckedVolume, effectsVolume: audio.sfxVolume}, fps);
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
      {sounds.filter((s) => plays(s.layer)).map((s) => s.music
        ? <Audio key={s.key} src={staticFile(s.src)} volume={(f) => musicVolume(f, speaking, durationInFrames, fps, s.music!)} loop loopVolumeCurveBehavior="extend" />
        : <Sequence key={s.key} from={s.from}><Audio src={staticFile(s.src)} volume={s.volume} /></Sequence>)}
    </AbsoluteFill>
    </VideoContext.Provider>
  );
};
