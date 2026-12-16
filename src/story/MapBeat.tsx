import {useCurrentFrame} from 'remotion';
import {Message, Node, Wire} from '../studio/Diagram';
import {rise, useEnter, useMoment} from '../studio/motion';
import {color, colors, useLayout} from '../studio/theme';
import {CodeBlock, useCodeSize} from './CodeBlock';
import {MESSAGE_FRAMES, type Area, type MapView, type Note} from './types';

// Who talks to whom. Stacked in 4:5 so messages travel down and up; side by side in 16:9.
export const MapBeat = ({area, start, still, ...p}: MapView & {area: Area; start: number; still?: boolean}) => {
  const built = still ? start - 30 : start; // boxes already on screen do not animate in again
  const {portrait} = useLayout();
  const frame = useCurrentFrame();
  const moment = useMoment();
  const n = p.nodes.length;
  const bannerH = p.banner ? 100 : 0;
  const noteH = p.note ? 100 : 0;
  const code = useCodeSize(p.code?.code ?? 'x', {w: area.w, h: portrait ? 430 : 400});
  const codeH = p.code ? code.height : 0;
  const top = area.y + bannerH;
  const h = area.h - bannerH - noteH - (p.code ? codeH + 26 : 0);
  const nodeH = portrait ? (p.code ? 110 : n > 2 ? 130 : 170) : p.code ? 150 : 210;
  const gap = portrait ? (p.code ? 110 : Math.min(210, (h - nodeH * n) / (n - 1))) : 0;
  const nodeW = portrait ? Math.round(area.w * 0.82) : n > 2 ? 300 : 420;
  const stack = nodeH * n + gap * (n - 1);
  const boxes = Object.fromEntries(p.nodes.map((node, i) => [node.id, portrait
    ? {x: area.x + (area.w - nodeW) / 2, y: top + (h - stack) / 2 + i * (nodeH + gap), w: nodeW, h: nodeH}
    : {x: area.x + i * ((area.w - nodeW) / (n - 1)), y: top + (h - nodeH) / 2, w: nodeW, h: nodeH}]));
  const edges = (from: string, to: string) => {
    const a = boxes[from], b = boxes[to];
    if (portrait) return a.y < b.y ? {from: {x: a.x + a.w / 2, y: a.y + a.h}, to: {x: b.x + b.w / 2, y: b.y}} : {from: {x: a.x + a.w / 2, y: a.y}, to: {x: b.x + b.w / 2, y: b.y + b.h}};
    return a.x < b.x ? {from: {x: a.x + a.w, y: a.y + a.h / 2}, to: {x: b.x, y: b.y + b.h / 2}} : {from: {x: a.x, y: a.y + a.h / 2}, to: {x: b.x + b.w, y: b.y + b.h / 2}};
  };
  const sent = (p.messages ?? []).map((m) => ({...m, start: Math.max(start + 8, moment(m.at))}));

  return (
    <>
      {p.banner && <Banner {...p.banner} top={area.y} left={area.x} width={area.w} />}
      {p.nodes.slice(1).map((node, i) => <Wire key={node.id} {...edges(p.nodes[i].id, node.id)} at={built + 4} />)}
      {p.nodes.map((node, i) => {
        const on = p.active?.find((a) => a.node === node.id && frame >= moment(a.at) && (!a.until || frame < moment(a.until)));
        const arriving = sent.some((m) => m.to === node.id && frame >= m.start + MESSAGE_FRAMES && frame < m.start + MESSAGE_FRAMES + 20);
        return <Node key={node.id} {...boxes[node.id]} label={node.label} detail={on?.detail ?? node.detail} accent={node.accent} at={built + i * 3} active={on ? 0.6 + 0.4 * Math.sin(frame / 5) : arriving ? 1 : 0} />;
      })}
      {sent.map((m, i) => {
        // A label stays until the next message needs its place.
        const next = sent.slice(i + 1).find((x) => [x.from, x.to].sort().join() === [m.from, m.to].sort().join());
        const end = m.start + MESSAGE_FRAMES;
        return <Message key={m.label} {...edges(m.from, m.to)} start={m.start} end={end} hold={next ? Math.max(0, next.start - end - 8) : 600} label={m.label} accent={m.accent} size={30} />;
      })}
      {p.note && <Banner {...p.note} top={area.y + area.h - (p.code ? codeH + 26 : 0) - 84} left={area.x} width={area.w} />}
      {p.code && <CodeBlock {...p.code} area={{x: area.x, y: area.y + area.h - codeH, w: area.w, h: codeH}} start={sent[0]?.start ?? start} center={false} />}
    </>
  );
};

export const Banner = ({at, text, accent = 'amber', top, left, width}: Note & {top: number; left: number; width: number}) => {
  const moment = useMoment();
  const frame = useCurrentFrame();
  const from = moment(at);
  const p = useEnter(from);
  if (frame < from) return null;
  return (
    <div style={{position: 'absolute', top, left, width, display: 'flex', justifyContent: 'center', ...rise(p, 20)}}>
      <div style={{padding: '14px 34px', borderRadius: 20, border: `2px solid ${color(accent)}`, background: `${color(accent)}22`, color: colors.text, fontSize: 36, fontWeight: 700, whiteSpace: 'nowrap'}}>{text}</div>
    </div>
  );
};
