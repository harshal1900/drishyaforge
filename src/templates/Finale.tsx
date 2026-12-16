// Closing payoff: lines of text fold into a working button, which gets pressed.
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Cursor} from '../studio/Cursor';
import {clamp, rise, useEnter, useMoment} from '../studio/motion';
import {Rich} from '../studio/Text';
import {color, colors, type, useLayout} from '../studio/theme';
import type {Moment} from '../studio/timeline';

export type FinaleProps = {tell: string; act: string; button: string; done: string; series: string; turn: Moment; press: Moment};

export const Finale = (p: FinaleProps) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {width, height, portrait, margin, inner} = useLayout();
  const moment = useMoment();
  const turn = moment(p.turn);
  const press = moment(p.press);
  const m = spring({frame: frame - turn, fps, config: {damping: 16, mass: 0.7}});
  const pressed = frame >= press;
  const wave = interpolate(frame, [press, press + 26], [0, 1], clamp);
  const centreY = height * 0.5;
  const size = portrait ? 84 : 100;
  const bars = [0.92, 0.7, 0.85, 0.55, 0.78];
  const buttonW = 640, buttonH = 132;
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', left: margin, width: inner, top: centreY - (portrait ? 420 : 390), textAlign: 'center', fontFamily: type.heading, fontWeight: 800, fontSize: size, lineHeight: 1.12, whiteSpace: 'pre-line'}}>
        <div style={{...rise(useEnter(0)), opacity: 1 - 0.68 * m, color: colors.text}}>{p.tell}</div>
        <div style={{...rise(m, 50), marginTop: 30}}><Rich text={p.act} /></div>
      </div>
      {bars.map((w, i) => {
        // Each line of "text" slides to the same place and becomes the button.
        const full = inner * 0.8 * w;
        return (
          <div key={i} style={{position: 'absolute', left: width / 2 - interpolate(m, [0, 1], [full, buttonW]) / 2, width: interpolate(m, [0, 1], [full, buttonW]),
            top: interpolate(m, [0, 1], [centreY + 20 + i * 62, centreY + 130]), height: interpolate(m, [0, 1], [24, buttonH]), borderRadius: 40,
            background: m > 0.5 ? (pressed ? color('green') : color('blue')) : '#3a4468', opacity: Math.min(1, Math.max(0, (frame - 6 - i * 3) / 6)) * (i === 0 ? 1 : 1 - m)}} />
        );
      })}
      {m > 0.6 && (
        <div style={{position: 'absolute', left: width / 2 - buttonW / 2, top: centreY + 130, width: buttonW, height: buttonH, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 52, fontWeight: 800, color: pressed ? '#06101f' : 'white', opacity: interpolate(m, [0.6, 1], [0, 1], clamp), transform: `scale(${frame >= press && frame < press + 6 ? 0.96 : 1})`}}>
          {pressed ? p.done : p.button}
        </div>
      )}
      {pressed && <div style={{position: 'absolute', left: width / 2 - buttonW / 2, top: centreY + 130, width: buttonW, height: buttonH, borderRadius: 40, border: `5px solid ${color('green')}`, transform: `scale(${1 + wave * 0.5}, ${1 + wave * 1.6})`, opacity: 1 - wave}} />}
      <Cursor from={{x: width * 0.75, y: centreY + 420}} to={{x: width / 2 + 190, y: centreY + 210}} start={press - 22} click={press} />
      <div style={{position: 'absolute', left: margin, width: inner, top: centreY + 340, textAlign: 'center', fontSize: 34, fontWeight: 600, color: colors.muted, ...rise(useEnter(press + 8))}}>{p.series}</div>
    </AbsoluteFill>
  );
};
