import {Img, interpolate, useCurrentFrame} from 'remotion';
import {fileSrc} from '../timeline/source';
import {Cursor} from '../studio/Cursor';
import {clamp, rise, useEnter, useMoment, useProgress} from '../studio/motion';
import {Pill} from '../studio/Text';
import {color, colors, type, useLayout} from '../studio/theme';
import type {Area, AppView, Box} from './types';

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const mix = (a: number, b: number, p: number) => a + (b - a) * p;

// The running application, with a camera that moves to whatever is being explained.
export const AppBeat = ({area, start, ...p}: AppView & {area: Area; start: number}) => {
  const frame = useCurrentFrame();
  const moment = useMoment();
  const {portrait} = useLayout();
  const chipH = p.shots.some((s) => s.chip) ? 76 : 0;
  const card = {x: area.x, y: area.y + chipH, w: area.w, h: area.h - chipH};
  const ratio = p.size.height / p.size.width;

  // Camera: the image width and position that put a box in the middle of the card.
  const view = (box: Box = {x: 0, y: 0, w: 1, h: 1}) => {
    const w = Math.min(card.w / box.w, card.h / (box.h * ratio));
    const h = w * ratio;
    const place = (size: number, total: number, centre: number) => (total <= size ? (size - total) / 2 : Math.min(0, Math.max(size - total, size / 2 - centre * total)));
    return {w, x: place(card.w, w, box.x + box.w / 2), y: place(card.h, h, box.y + box.h / 2)};
  };
  const moves = ((!portrait && p.wideCamera) || p.camera || [{at: [0, 0] as [number, number]}]).map((c, i) => ({at: i === 0 ? start : moment(c.at), to: view(c.box)}));
  let cam = moves[0].to;
  for (const m of moves.slice(1)) {
    const t = ease(interpolate(frame, [m.at, m.at + 26], [0, 1], clamp));
    cam = {w: mix(cam.w, m.to.w, t), x: mix(cam.x, m.to.x, t), y: mix(cam.y, m.to.y, t)};
  }
  const on = (box: Box) => ({left: cam.x + box.x * cam.w, top: cam.y + box.y * cam.w * ratio, width: box.w * cam.w, height: box.h * cam.w * ratio});
  const chip = [...p.shots].reverse().find((s, i) => i === p.shots.length - 1 || frame >= moment(s.at!))?.chip;
  const click = p.click && {at: moment(p.click.at), box: on(p.click.box)};
  const stampAt = p.stamp ? moment(p.stamp.at) : 0;

  return (
    <>
      {chip && (
        <div key={chip} style={{position: 'absolute', left: area.x, width: area.w, top: area.y, display: 'flex', justifyContent: 'center'}}>
          <Pill accent="violet" style={{fontFamily: type.code, fontSize: 32}}>{chip}</Pill>
        </div>
      )}
      <div style={{position: 'absolute', left: card.x, top: card.y, width: card.w, height: card.h, overflow: 'hidden', borderRadius: 30, background: colors.surface, border: `1.5px solid ${colors.line}`, boxShadow: '0 40px 90px rgba(0,0,0,0.55)'}}>
        {p.shots.map((s, i) => (
          <Shot key={s.file} file={s.file} at={i === 0 ? start - 20 : moment(s.at!)} style={{left: cam.x, top: cam.y, width: cam.w, height: (cam.w * s.height) / s.width}} />
        ))}
        {p.rings?.map((r) => <Ring key={`${r.label}-${r.box.y}`} at={moment(r.at)} until={r.until ? moment(r.until) : undefined} accent={r.accent} label={r.label} style={on(r.box)} />)}
        {click && frame < click.at + 20 && (
          <Cursor from={{x: card.w * 0.6, y: card.h * 0.92}} to={{x: click.box.left + click.box.width / 2, y: click.box.top + click.box.height / 2}} start={click.at - 24} click={click.at} />
        )}
      </div>
      {p.stamp && frame >= stampAt && <Stamp at={stampAt} text={p.stamp.text} accent={p.stamp.accent} area={card} />}
    </>
  );
};

const Shot = ({file, at, style}: {file: string; at: number; style: React.CSSProperties}) => (
  <Img src={fileSrc(file)} style={{position: 'absolute', ...style, opacity: useProgress(at, at + 9)}} />
);

const Ring = ({at, until, accent = 'cyan', label, style}: {at: number; until?: number; accent?: string; label?: string; style: {left: number; top: number; width: number; height: number}}) => {
  const frame = useCurrentFrame();
  const p = useEnter(at, 20);
  if (frame < at || (until !== undefined && frame >= until)) return null;
  const pad = 14 + (1 - p) * 40;
  return (
    <div style={{position: 'absolute', left: style.left - pad, top: style.top - pad, width: style.width + pad * 2, height: style.height + pad * 2, borderRadius: 22, border: `5px solid ${color(accent)}`, boxShadow: `0 0 44px ${color(accent)}aa`, opacity: p}}>
      {label && <div style={{position: 'absolute', left: '50%', top: '100%', transform: 'translate(-50%, 14px)', padding: '8px 20px', borderRadius: 14, background: color(accent), color: '#06101f', fontSize: 32, fontWeight: 700, whiteSpace: 'nowrap'}}>{label}</div>}
    </div>
  );
};

const Stamp = ({at, text, accent = 'green', area}: {at: number; text: string; accent?: string; area: Area}) => (
  <div style={{position: 'absolute', left: area.x, width: area.w, top: area.y + area.h - 62, display: 'flex', justifyContent: 'center', ...rise(useEnter(at), 40)}}>
    <div style={{padding: '18px 40px', borderRadius: 99, background: color(accent), color: '#06101f', fontSize: 42, fontWeight: 800, boxShadow: `0 0 60px ${color(accent)}99`, whiteSpace: 'nowrap'}}>{text}</div>
  </div>
);
