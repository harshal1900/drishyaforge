import {useContext} from 'react';
import {useCurrentFrame, useVideoConfig} from 'remotion';
import {textDirection} from '../timeline/direction';
import {SceneContext} from './motion';
import {type, useLayout} from './theme';
import {VideoContext} from './video';

export const Subtitles = () => {
  const scene = useContext(SceneContext)!;
  const {video, cast} = useContext(VideoContext);
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {portrait, width, height, tall, captionBottom, captionSide} = useLayout();
  const line = [...scene.lines].reverse().find((l) => frame >= l.at);
  if (!line) return null;
  const t = (frame - line.at) / fps;
  const cue = line.cues.find((c) => t >= c.start && t < c.end);
  if (!cue) return null;
  const captions = video?.captions;
  const who = (scene as any).dialogue?.[scene.lines.indexOf(line)]?.who;
  const speaker = captions?.speakerNames && who ? cast?.[who] : undefined;
  return (
    <div style={{position: 'absolute', zIndex: 10, left: captionSide, width: width - captionSide * 2, ...(captions?.position === 'top' ? {top: tall ? 220 : 40} : tall ? {bottom: captionBottom} : speaker ? {bottom: 34} : {top: height - (portrait ? 180 : 130)}), display: 'flex', justifyContent: 'center'}}>
      <div style={{maxWidth: '100%', direction: textDirection(cue.text), textAlign: 'center', fontSize: captions?.size ?? type.subtitle, fontWeight: 600, lineHeight: 1.3, padding: '12px 30px', borderRadius: 18, background: 'rgba(2,4,10,0.82)'}}>
        {speaker && <span style={{color: speaker.colors.accent, marginInlineEnd: 12}}>{speaker.name}:</span>}
        {cue.text}
      </div>
    </div>
  );
};
