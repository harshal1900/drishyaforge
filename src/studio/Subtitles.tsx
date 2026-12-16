import {useContext} from 'react';
import {useCurrentFrame, useVideoConfig} from 'remotion';
import {SceneContext} from './motion';
import {type, useLayout} from './theme';

export const Subtitles = () => {
  const scene = useContext(SceneContext)!;
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {portrait, width, margin, height} = useLayout();
  const line = [...scene.lines].reverse().find((l) => frame >= l.at);
  if (!line) return null;
  const t = (frame - line.at) / fps;
  const cue = line.cues.find((c) => t >= c.start && t < c.end);
  if (!cue) return null;
  return (
    <div style={{position: 'absolute', left: margin, width: width - margin * 2, top: height - (portrait ? 180 : 130), display: 'flex', justifyContent: 'center'}}>
      <div style={{maxWidth: '100%', textAlign: 'center', fontSize: type.subtitle, fontWeight: 600, lineHeight: 1.3, padding: '12px 30px', borderRadius: 18, background: 'rgba(2,4,10,0.82)'}}>
        {cue.text}
      </div>
    </div>
  );
};
