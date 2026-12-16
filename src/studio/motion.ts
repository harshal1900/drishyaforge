import {createContext, useContext} from 'react';
import {interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {animation} from './theme';
import {momentFrame, type Moment, type TimedScene} from './timeline';

export const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

export const SceneContext = createContext<TimedScene | null>(null);

// cue(1, 0.5) is the frame halfway through the second spoken line of this scene.
export const useCue = () => {
  const scene = useContext(SceneContext)!;
  const {fps} = useVideoConfig();
  return (line = 0, fraction = 0) => momentFrame(scene, [line, fraction], fps);
};

// Same, for any kind of moment, including a phrase from the narration.
export const useMoment = () => {
  const scene = useContext(SceneContext)!;
  const {fps} = useVideoConfig();
  return (moment: Moment) => momentFrame(scene, moment, fps);
};

// 0 → 1 entrance starting at frame `at`.
export const useEnter = (at = 0, frames = animation.enterFrames) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  return spring({frame: frame - at, fps, config: {damping: 200}, durationInFrames: frames});
};

export const useProgress = (from: number, to: number) =>
  interpolate(useCurrentFrame(), [from, Math.max(to, from + 1)], [0, 1], clamp);

export const rise = (p: number, distance = 36) => ({opacity: p, transform: `translateY(${(1 - p) * distance}px)`});
