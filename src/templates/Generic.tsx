import {AbsoluteFill, useCurrentFrame} from 'remotion';
import {CodeEditor} from '../studio/CodeEditor';
import {Message, Node, Wire} from '../studio/Diagram';
import {useFitGuard} from '../studio/guard';
import {rise, useCue, useEnter} from '../studio/motion';
import {Callout, Pill, Title} from '../studio/Text';
import {color, colors, type, useLayout} from '../studio/theme';
import {panel} from '../studio/Window';

export type CompareProps = {title: string; sides: {label: string; accent: string; points: string[]}[]};
export const Compare = ({title, sides}: CompareProps) => {
  const {portrait, margin, top, bottom, inner} = useLayout();
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', left: margin, top, width: inner}}><Title text={title} size={portrait ? 64 : 76} align="center" /></div>
      <div style={{position: 'absolute', left: margin, top: top + 220, width: inner, height: bottom - top - 220, display: 'flex', flexDirection: portrait ? 'column' : 'row', gap: 40}}>
        {sides.map((side, i) => <Side key={side.label} {...side} at={12 + i * 20} />)}
      </div>
    </AbsoluteFill>
  );
};

const Side = ({label, accent, points, at}: CompareProps['sides'][number] & {at: number}) => {
  const ref = useFitGuard<HTMLDivElement>(`comparison "${label}"`);
  return (
    <div ref={ref} style={{...panel, ...rise(useEnter(at), 60), flex: 1, minHeight: 0, overflow: 'hidden', padding: 40, borderTop: `6px solid ${color(accent)}`}}>
      <Pill accent={accent}>{label}</Pill>
      <div style={{marginTop: 30, display: 'flex', flexDirection: 'column', gap: 24, fontSize: type.bodySize + 2, fontWeight: 600}}>
        {points.map((point, i) => <Point key={point} at={at + 12 + i * 8} accent={accent}>{point}</Point>)}
      </div>
    </div>
  );
};

const Point = ({at, accent, children}: {at: number; accent: string; children: string}) => (
  <div style={{...rise(useEnter(at), 16), display: 'flex', gap: 18}}><span style={{color: color(accent)}}>→</span>{children}</div>
);

export type CodeProps = {title: string; file: string; code: string; steps: {at: number; lines: number[]; note: string}[]};
export const CodeWalkthrough = ({title, file, code, steps}: CodeProps) => {
  const {portrait, margin, top, bottom, inner} = useLayout();
  const cue = useCue();
  const frame = useCurrentFrame();
  const highlights = steps.map((s) => ({at: cue(0, s.at), lines: s.lines}));
  const step = [...steps].reverse().find((s) => frame >= cue(0, s.at));
  const noteHeight = 150;
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', left: margin, top: top - 10, width: inner}}><Title text={title} size={portrait ? 60 : 70} /></div>
      <CodeEditor code={code} title={file} highlights={highlights} size={portrait ? 28 : type.codeSize} style={{position: 'absolute', left: margin, top: top + 110, width: portrait ? inner : 1180, height: bottom - top - 110 - (portrait ? noteHeight : 0)}} />
      <div style={{position: 'absolute', ...(portrait ? {left: margin, top: bottom - noteHeight + 24, width: inner} : {left: margin + 1220, top: top + 260, width: inner - 1220})}}>
        {step && <Callout key={step.note} text={step.note} at={cue(0, step.at)} accent="cyan" />}
      </div>
    </AbsoluteFill>
  );
};

export type ArchitectureProps = {title: string; nodes: {label: string; detail: string; accent: string}[]; messages: string[]};
export const Architecture = ({title, nodes, messages}: ArchitectureProps) => {
  const {portrait, margin, top, bottom, inner, width} = useLayout();
  const n = nodes.length;
  // The gap must be wide enough for a message label to travel inside it.
  const gap = portrait ? 130 : n > 2 ? 420 : 620;
  const boxes = nodes.map((_, i) =>
    portrait
      ? {x: width / 2 - 320, y: top + 200 + i * (170 + gap), w: 640, h: 170}
      : {x: margin + i * ((inner + gap) / n), y: (top + bottom) / 2 - 80, w: (inner + gap) / n - gap, h: 220},
  );
  const link = (i: number) => {
    const a = boxes[i], b = boxes[i + 1];
    return portrait
      ? {from: {x: width / 2, y: a.y + a.h}, to: {x: width / 2, y: b.y}}
      : {from: {x: a.x + a.w, y: a.y + a.h / 2}, to: {x: b.x, y: b.y + b.h / 2}};
  };
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', left: margin, top, width: inner}}><Title text={title} size={portrait ? 64 : 76} align="center" /></div>
      {nodes.slice(1).map((_, i) => <Wire key={i} {...link(i)} at={10 + i * 8} />)}
      {nodes.map((node, i) => <Node key={node.label} {...boxes[i]} {...node} at={6 + i * 8} active={0.5} />)}
      {messages.map((label, i) => <Message key={label} {...link(i)} size={portrait ? 30 : 26} start={34 + i * 30} end={64 + i * 30} label={label} accent={nodes[i].accent} />)}
    </AbsoluteFill>
  );
};

export type ClosingProps = {headline: string; takeaway: string; next?: string};
export const Closing = ({headline, takeaway, next}: ClosingProps) => {
  const {margin, inner, portrait} = useLayout();
  return (
    <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', padding: `0 ${margin}px`, gap: 46}}>
      <div style={{width: inner}}><Title text={headline} size={portrait ? 88 : 118} align="center" /></div>
      <div style={{...rise(useEnter(18)), maxWidth: 1300, textAlign: 'center', fontSize: type.bodySize + 6, color: colors.muted, lineHeight: 1.4}}>{takeaway}</div>
      {next && <div style={rise(useEnter(34))}><Pill accent="cyan">{next}</Pill></div>}
    </AbsoluteFill>
  );
};
