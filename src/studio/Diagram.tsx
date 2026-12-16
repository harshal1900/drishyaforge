import {interpolate, useCurrentFrame} from 'remotion';
import {useFitGuard} from './guard';
import {clamp, rise, useEnter, useProgress} from './motion';
import {color, colors, type} from './theme';
import {panel} from './Window';

export type Point = {x: number; y: number};

// Architecture node. `active` (0–1) lights it up.
/** `compact` uses smaller text, for a short row. */
export const Node = ({x, y, w, h, label, detail, accent = 'blue', active = 0, at = 0, compact = false}: {x: number; y: number; w: number; h: number; label: string; detail?: string; accent?: string; active?: number; at?: number; compact?: boolean}) => {
  const ref = useFitGuard<HTMLDivElement>(`box "${label}"`);
  return (
    <div ref={ref} style={{...panel, ...rise(useEnter(at)), position: 'absolute', left: x, top: y, width: w, height: h, overflow: 'hidden', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: compact ? 0 : 6, textAlign: 'center', whiteSpace: 'nowrap', lineHeight: 1.2, borderColor: active > 0.05 ? color(accent) : colors.line, boxShadow: `0 0 ${60 * active}px ${color(accent)}66, 0 30px 60px rgba(0,0,0,0.5)`}}>
      <div style={{fontSize: compact ? type.minSize + 2 : type.bodySize, fontWeight: 700}}>{label}</div>
      {detail && <div style={{fontSize: compact ? type.minSize - 3 : type.minSize, color: colors.muted}}>{detail}</div>}
    </div>
  );
};

export const Wire = ({from, to, accent = 'blue', at = 0}: {from: Point; to: Point; accent?: string; at?: number}) => {
  const p = useEnter(at, 24);
  const frame = useCurrentFrame();
  return (
    <svg style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}} width={1} height={1}>
      <line x1={from.x} y1={from.y} x2={from.x + (to.x - from.x) * p} y2={from.y + (to.y - from.y) * p} stroke={color(accent)} strokeOpacity={0.5} strokeWidth={4} strokeDasharray="2 16" strokeLinecap="round" strokeDashoffset={-frame} />
    </svg>
  );
};

// A labelled message between the facing edges of two boxes. The label stays wholly inside the gap between
// them, so it never covers either box, and it stays put after arriving so it can be read. Boxes may sit side
// by side (the label moves across) or one above the other (it moves down or up).
export const Message = ({from, to, start, end, hold = 24, label, accent = 'blue', size = type.minSize}: {
  from: Point; to: Point; start: number; end: number; hold?: number; label: string; accent?: string; size?: number;
}) => {
  const frame = useCurrentFrame();
  const p = interpolate(useProgress(start, end), [0, 1], [0, 1], {easing: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)});
  const across = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);
  const forward = across ? to.x > from.x : to.y > from.y;
  const arrow = across ? (forward ? '→' : '←') : forward ? '↓' : '↑';
  const text = arrow === '←' ? `← ${label}` : `${label} ${arrow}`;
  // Menlo characters are 0.602 em wide.
  const w = Math.ceil(text.length * size * 0.603) + 36;
  const h = Math.round(size * 1.3) + 20;
  const gap = 8;
  const room = Math.abs(across ? to.x - from.x : to.y - from.y);
  const need = (across ? w : h) + gap * 2;
  if (need > room) throw new Error(`Layout check: message label "${label}" (${need}px) does not fit between the boxes (${Math.round(room)}px)`);
  if (frame < start || frame > end + hold + 6) return null;
  const travel = gap + need / 2 - gap + (room - need) * p;
  const centre = across ? {x: from.x + (forward ? travel : -travel), y: from.y} : {x: from.x, y: from.y + (forward ? travel : -travel)};
  const opacity = interpolate(frame, [start, start + 4, end + hold, end + hold + 6], [0, 1, 1, 0], clamp);
  return (
    <div style={{position: 'absolute', left: centre.x - w / 2, top: centre.y - h / 2, width: w, height: h, display: 'flex', alignItems: 'center', justifyContent: 'center', opacity, borderRadius: 14, background: color(accent), color: '#06101f', fontFamily: type.code, fontWeight: 700, fontSize: size, whiteSpace: 'nowrap', boxShadow: `0 0 36px ${color(accent)}88`}}>
      {text}
    </div>
  );
};
