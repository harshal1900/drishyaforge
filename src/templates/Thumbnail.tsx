// Cover images for a video. Two designs, both sizes; all words and the screenshot come from the episode.
import {AbsoluteFill, Img, staticFile} from 'remotion';
import {Background} from '../studio/Background';
import {Pill, Rich} from '../studio/Text';
import {color, colors, type, useLayout} from '../studio/theme';

export type ThumbnailProps = {
  /** 'title' needs words only; the other two also show a screenshot or illustration. */
  design: 'title' | 'before-after' | 'big-name';
  title: string;
  name: string;
  subtitle: string;
  wall: string;
  snippet: string;
  note: string;
  /** Screenshot, and the part of it to show (fractions of its height). */
  shot: {file: string; width: number; height: number; from: number; to: number};
};

const Screen = ({shot, width}: {shot: ThumbnailProps['shot']; width: number}) => {
  const full = (width * shot.height) / shot.width;
  return (
    <div style={{width, height: full * (shot.to - shot.from), overflow: 'hidden', borderRadius: 30, border: `3px solid ${color('cyan')}`, boxShadow: `0 0 70px ${color('cyan')}55, 0 40px 80px rgba(0,0,0,0.6)`, background: colors.surface, position: 'relative', flexShrink: 0}}>
      <Img src={staticFile(shot.file)} style={{position: 'absolute', left: 0, top: -full * shot.from, width, height: full}} />
    </div>
  );
};

const Heading = ({text, size}: {text: string; size: number}) => (
  <div style={{fontFamily: type.heading, fontWeight: 800, fontSize: size, lineHeight: 1.06, letterSpacing: -size * 0.02, whiteSpace: 'pre-line'}}><Rich text={text} /></div>
);

export const Thumbnail = ({design, title, name, subtitle, wall, snippet, note, shot}: ThumbnailProps) => {
  const {portrait, margin, width, height} = useLayout();
  const foot = <div style={{position: 'absolute', left: margin, right: margin, bottom: portrait ? 40 : 110, display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
    <div style={{fontSize: 34, fontWeight: 700, color: colors.muted}}>{design !== 'before-after' ? '' : <><span style={{color: colors.text}}>{name}</span> · {subtitle}</>}</div>
    <Pill accent="amber" style={{fontSize: 26}}>{note}</Pill>
  </div>;
  const chat = (w: number, h: number) => (
    <div style={{width: w, height: h, overflow: 'hidden', borderRadius: 26, background: '#ffffff0a', border: `2px solid ${colors.line}`, padding: '24px 32px', fontSize: 29, lineHeight: 1.5, color: colors.muted, maskImage: 'linear-gradient(black 55%, transparent)', flexShrink: 0}}>{wall}</div>
  );
  const arrow = <div style={{fontSize: 76, fontWeight: 800, color: color('cyan'), lineHeight: 1}}>{portrait ? '↓' : '→'}</div>;
  const code = <div style={{fontFamily: type.code, fontSize: portrait ? 34 : 36, fontWeight: 700, padding: '18px 30px', borderRadius: 18, background: `${color('violet')}2e`, border: `2px solid ${color('violet')}`, whiteSpace: 'pre', width: 'fit-content'}}>{snippet}</div>;

  return (
    <AbsoluteFill style={{color: colors.text, fontFamily: type.body, background: colors.background}}>
      <Background />
      {design === 'title' && (
        <div style={{position: 'absolute', left: margin, right: margin, top: 0, bottom: portrait ? 120 : 170, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', gap: 40}}>
          <Heading text={title} size={portrait ? 130 : 150} />
          <div style={{fontSize: portrait ? 52 : 60, fontWeight: 600, color: colors.muted, whiteSpace: 'pre-line'}}>{subtitle}</div>
        </div>
      )}
      {design === 'before-after' && portrait && (
        <div style={{position: 'absolute', left: margin, width: width - margin * 2, top: 64, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 26}}>
          <div style={{alignSelf: 'flex-start'}}><Heading text={title} size={108} /></div>
          {chat(width - margin * 2, 200)}
          {arrow}
          <Screen shot={shot} width={840} />
        </div>
      )}
      {design === 'before-after' && !portrait && (
        <>
          <div style={{position: 'absolute', left: margin, width: 820, top: 90, display: 'flex', flexDirection: 'column', gap: 44}}>
            <Heading text={title} size={116} />
            {chat(760, 420)}
          </div>
          <div style={{position: 'absolute', left: 890, top: height / 2 - 60}}>{arrow}</div>
          <div style={{position: 'absolute', right: margin, top: 250}}><Screen shot={shot} width={820} /></div>
        </>
      )}
      {design === 'big-name' && (
        <>
          <div style={{position: 'absolute', left: margin, width: portrait ? width - margin * 2 : 880, top: portrait ? 60 : 100, display: 'flex', flexDirection: 'column', alignItems: portrait ? 'center' : 'flex-start', textAlign: portrait ? 'center' : 'left', gap: portrait ? 18 : 34}}>
            <div style={{fontFamily: type.heading, fontWeight: 800, fontSize: portrait ? 230 : 300, lineHeight: 0.95, color: color('cyan'), textShadow: `0 0 80px ${color('cyan')}66`}}>{name}</div>
            <Heading text={subtitle} size={portrait ? 62 : 72} />
            {!portrait && code}
          </div>
          {portrait ? (
            <div style={{position: 'absolute', left: 0, width, top: 500, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 24}}>
              {code}
              <Screen shot={shot} width={860} />
            </div>
          ) : (
            <div style={{position: 'absolute', right: margin, top: 250}}><Screen shot={shot} width={840} /></div>
          )}
        </>
      )}
      {foot}
    </AbsoluteFill>
  );
};
