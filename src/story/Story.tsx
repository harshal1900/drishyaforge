import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {clamp, useMoment} from '../studio/motion';
import {Title} from '../studio/Text';
import {useLayout} from '../studio/theme';
import {AppBeat} from './AppBeat';
import {MapBeat} from './MapBeat';
import {MediaBeat} from './MediaBeat';
import {CodeBeat, CompareBeat, HeadlineBeat, TransformBeat, TreeBeat, VideoBeat} from './OtherBeats';
import type {Beat, StoryProps} from './types';

const views: Record<Beat['view'], React.ComponentType<any>> = {
  app: AppBeat, media: MediaBeat, code: CodeBeat, map: MapBeat, compare: CompareBeat, tree: TreeBeat, headline: HeadlineBeat, transform: TransformBeat, video: VideoBeat,
};
const CHANGE = 10;

// The area between the heading and the subtitles.
export const useStage = () => {
  const {portrait, margin, top, bottom, inner} = useLayout();
  return portrait ? {x: margin - 12, y: top + 100, w: inner + 24, h: bottom - top - 100} : {x: margin, y: top + 110, w: inner, h: bottom - top - 110};
};

export const Story = ({beats}: StoryProps) => {
  const frame = useCurrentFrame();
  const moment = useMoment();
  const area = useStage();
  const {portrait, margin, top, inner} = useLayout();
  const starts = beats.map((b, i) => (i === 0 ? 0 : moment(b.at)));
  return (
    <AbsoluteFill>
      {beats.map((beat, i) => {
        const start = starts[i];
        const end = starts[i + 1];
        if (frame < start || (end !== undefined && frame >= end)) return null;
        // The old view shrinks away, then the new one settles in from closer up.
        // A diagram that carries on under the same heading stays on screen instead of fading out and in.
        const carries = (a?: Beat, b?: Beat) => a?.view === 'map' && b?.view === 'map' && a.heading === b.heading && a.nodes.length === b.nodes.length;
        const still = carries(beats[i - 1], beat);
        const enter = i === 0 || still ? 1 : interpolate(frame, [start, start + CHANGE], [0, 1], clamp);
        const leave = end === undefined || carries(beat, beats[i + 1]) ? 0 : interpolate(frame, [end - CHANGE, end], [0, 1], clamp);
        const View = views[beat.view];
        const sameHeading = i > 0 && beats[i - 1].heading === beat.heading;
        return (
          <AbsoluteFill key={i}>
            <div style={{position: 'absolute', left: margin, top: top - 30, width: inner, opacity: (sameHeading ? 1 : enter) * (beats[i + 1]?.heading === beat.heading ? (frame < end! ? 1 : 0) : 1 - leave)}}>
              <Title text={beat.heading} at={sameHeading ? -30 : start} size={portrait ? 56 : 64} />
            </div>
            <AbsoluteFill style={{opacity: enter * (1 - leave), transform: `scale(${1 + (1 - enter) * 0.06 - leave * 0.05})`, transformOrigin: `50% ${area.y + area.h / 2}px`}}>
              <View {...beat} area={area} start={start} still={still} />
            </AbsoluteFill>
          </AbsoluteFill>
        );
      })}
    </AbsoluteFill>
  );
};
