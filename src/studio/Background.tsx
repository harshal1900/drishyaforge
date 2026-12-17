import {AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {color, colors} from './theme';

// Dark gradient, two slow-moving lights and a faint dot grid. No blur filters, so it renders quickly.
export const Background = ({accent = 'blue', second = 'violet', plain = false}: {accent?: string; second?: string; plain?: boolean}) => {
  const frame = useCurrentFrame();
  const {width, height, durationInFrames} = useVideoConfig();
  const glow = (hex: string, x: number, y: number, size: number) => (
    <div style={{position: 'absolute', left: x - size / 2, top: y - size / 2, width: size, height: size, background: `radial-gradient(closest-side, ${hex}38, ${hex}14 55%, transparent)`}} />
  );
  const dots = interpolate(frame, [0, durationInFrames], [0, 46]);
  return (
    <AbsoluteFill style={{background: `linear-gradient(170deg, ${colors.backgroundTop}, ${colors.background} 65%)`, overflow: 'hidden'}}>
      {glow(color(accent), width * 0.16 + Math.sin(frame / 90) * 90, height * 0.18 + Math.cos(frame / 110) * 60, width * 0.9)}
      {glow(color(second), width * 0.88 + Math.cos(frame / 100) * 80, height * 0.82 + Math.sin(frame / 80) * 50, width * 0.8)}
      {!plain && <AbsoluteFill style={{backgroundImage: `radial-gradient(${colors.line} 1.6px, transparent 1.8px)`, backgroundSize: '46px 46px', backgroundPosition: `0 ${dots}px`, opacity: 0.55, maskImage: 'radial-gradient(ellipse at 50% 40%, black 25%, transparent 78%)'}} />}
      <AbsoluteFill style={{boxShadow: 'inset 0 0 260px rgba(0,0,0,0.75)'}} />
    </AbsoluteFill>
  );
};
