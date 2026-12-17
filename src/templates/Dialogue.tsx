// Characters on a simple set, speaking in turn.
import {useContext} from 'react';
import {AbsoluteFill, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Figure} from '../characters/Figure';
import {stateAt, type Cast, type Line} from '../studio/dialogue';
import {SceneContext, useEnter, rise} from '../studio/motion';
import {VideoContext} from '../studio/video';
import {type, useLayout} from '../studio/theme';

export type DialogueProps = {background?: 'garden' | 'night' | 'room' | 'plain'; title?: string; order?: string[]};

const sets = {
  garden: {sky: ['#2f6fb0', '#8fd0e8'], ground: '#3f8a55', soil: '#6b4632'},
  night: {sky: ['#0b1030', '#38407a'], ground: '#23473c', soil: '#3d2c28'},
  room: {sky: ['#4a3b5c', '#77607f'], ground: '#8a6248', soil: '#5c3d2e'},
  plain: {sky: ['#10162a', '#18203a'], ground: '#18203a', soil: '#10162a'},
};

export const Dialogue = ({background = 'plain', title, order}: DialogueProps) => {
  const scene = useContext(SceneContext)!;
  const cast: Cast = useContext(VideoContext).cast ?? {};
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {width, height} = useLayout();
  const ids = order ?? Object.keys(cast);
  const lines: Line[] = (scene as any).dialogue;
  const n = scene.lines.reduce((current, l, i) => (frame >= l.at ? i : current), -1);
  const take = scene.lines[n] as (typeof scene.lines)[number] & {mouth?: number[]; mouthRate?: number} | undefined;
  const level = take && frame < take.at + take.frames ? take.mouth?.[Math.floor(((frame - take.at) / fps) * (take.mouthRate ?? 15))] ?? 0 : 0;
  const {state, sprout} = stateAt(lines, ids, Math.max(0, n));
  const set = sets[background];

  const horizon = height * 0.7;
  const slot = width / ids.length;
  const figureWidth = Math.min(slot * 0.82, height * 0.36);
  const figureHeight = figureWidth * 1.55;
  const speaking = n >= 0 ? lines[n].who : null;

  return (
    <AbsoluteFill style={{background: `linear-gradient(${set.sky[0]}, ${set.sky[1]} ${(horizon / height) * 100}%)`}}>
      <Scenery background={background} width={width} height={height} horizon={horizon} frame={frame} />
      <div style={{position: 'absolute', left: 0, right: 0, top: horizon, bottom: 0, background: set.ground}} />
      <div style={{position: 'absolute', left: 0, right: 0, top: horizon + height * 0.07, bottom: 0, background: set.soil}} />
      {title && <Heading text={title} />}
      {sprout !== undefined && <Sprout size={sprout} x={width / 2} y={horizon + height * 0.072} scale={Math.min(width, height) / 1080} />}
      {ids.map((id, i) => {
        const active = speaking === id;
        const since = take && active ? spring({frame: frame - take.at, fps, config: {damping: 200}, durationInFrames: 10}) : 0;
        const lean = ids.length === 2 ? (i === 0 ? -1 : 1) * width * 0.035 : 0;
        return (
          <div key={id} style={{position: 'absolute', left: slot * i + (slot - figureWidth) / 2 + lean, top: horizon + height * 0.045 - figureHeight, width: figureWidth, height: figureHeight, transform: `scale(${(i >= ids.length / 2 && ids.length > 1 ? -1 : 1) * (1 + since * 0.05)}, ${1 + since * 0.05})`, transformOrigin: '50% 100%', zIndex: active ? 2 : 1}}>
            <Figure character={cast[id]} expression={state[id].expression} pose={state[id].pose} mouth={active ? level : 0} frame={frame} seed={i} />
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

const Heading = ({text}: {text: string}) => {
  const {margin, inner, top} = useLayout();
  return <div style={{...rise(useEnter(4)), position: 'absolute', left: margin, width: inner, top, textAlign: 'center', fontFamily: type.heading, fontWeight: 800, fontSize: 72, textShadow: '0 4px 20px rgba(0,0,0,0.5)'}}>{text}</div>;
};

const Scenery = ({background, width, height, horizon, frame}: {background: string; width: number; height: number; horizon: number; frame: number}) => (
  <svg width={width} height={height} style={{position: 'absolute'}}>
    {background === 'garden' && <>
      <circle cx={width * 0.84} cy={height * 0.2} r={width * 0.07} fill="#ffe08a" />
      {[[0.18, 0.24, 1], [0.6, 0.31, 0.7]].map(([x, y, s]) => <g key={x} transform={`translate(${width * x + Math.sin(frame / 80 + x * 9) * 18} ${height * y}) scale(${s})`} fill="#ffffff" opacity={0.85}><ellipse rx={90} ry={34} /><circle cx={-20} cy={-22} r={38} /><circle cx={32} cy={-14} r={30} /></g>)}
      {[0.06, 0.94].map((x) => <ellipse key={x} cx={width * x} cy={horizon} rx={width * 0.18} ry={height * 0.09} fill="#2f7046" />)}
    </>}
    {background === 'night' && <>
      <circle cx={width * 0.8} cy={height * 0.18} r={width * 0.06} fill="#f4f1d0" />
      {Array.from({length: 26}, (_, i) => <circle key={i} cx={(i * 397) % width} cy={(i * 211) % (horizon * 0.8)} r={3} fill="#fff" opacity={0.4 + 0.5 * Math.abs(Math.sin(frame / 25 + i))} />)}
    </>}
    {background === 'room' && <rect x={width * 0.3} y={height * 0.16} width={width * 0.4} height={height * 0.22} rx={18} fill="#8fd0e8" stroke="#2c2033" strokeWidth={14} />}
  </svg>
);

const Sprout = ({size, x, y, scale}: {size: number; x: number; y: number; scale: number}) => (
  <svg width={240} height={260} viewBox="0 0 240 260" style={{position: 'absolute', left: x - 120 * scale, top: y - 230 * scale, width: 240 * scale, height: 260 * scale, zIndex: 3}}>
    <ellipse cx={120} cy={232} rx={70} ry={20} fill="#4a2f22" />
    {size > 0 && <g transform={`translate(120 230) scale(${0.3 + size * 0.7})`}>
      <path d="M0 0 Q-8 -60 0 -110" fill="none" stroke="#7bd66f" strokeWidth={14} strokeLinecap="round" />
      <path d="M0 -104 Q-78 -160 -92 -96 Q-40 -70 0 -104 Z" fill="#8ee27c" />
      <path d="M0 -110 Q70 -178 94 -114 Q46 -78 0 -110 Z" fill="#6ccf63" />
    </g>}
  </svg>
);
