import {Img, interpolate, OffthreadVideo, Sequence, useCurrentFrame, useVideoConfig} from 'remotion';
import {fileSrc} from '../timeline/source';
import {clamp, rise, useEnter, useMoment, useProgress} from '../studio/motion';
import {colors, useLayout} from '../studio/theme';
import {cameraFor, layerGeometry, look as lookAt} from './mediaLayout';
import type {Area, MediaLayer, MediaView} from './types';

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const mix = (a: number, b: number, p: number) => a + (b - a) * p;
const MOVE_FRAMES = 40;

/** Supplied pictures and clips composed on one stage, with a camera that moves between boxes (fractions of the stage). */
export const MediaBeat = ({area, start, layers, ...view}: MediaView & {area: Area; start: number}) => {
  const frame = useCurrentFrame();
  const moment = useMoment();
  const {w: W, h: H} = area;
  const {portrait} = useLayout();
  const moves = (cameraFor(view, portrait) ?? [{at: [0, 0] as [number, number]}]).map((c, i) => ({at: i === 0 ? start : moment(c.at), to: lookAt({w: W, h: H}, c.box)}));
  let cam = moves[0].to;
  for (const m of moves.slice(1)) {
    const t = ease(interpolate(frame, [m.at, m.at + MOVE_FRAMES], [0, 1], clamp));
    cam = {s: mix(cam.s, m.to.s, t), x: mix(cam.x, m.to.x, t), y: mix(cam.y, m.to.y, t)};
  }

  return (
    <div style={{position: 'absolute', left: area.x, top: area.y, width: W, height: H, overflow: 'hidden', borderRadius: 30, background: colors.surface, border: `1.5px solid ${colors.line}`, boxShadow: '0 40px 90px rgba(0,0,0,0.55)', ...rise(useEnter(start), 40)}}>
      <div style={{position: 'absolute', left: 0, top: 0, width: W, height: H, transformOrigin: '0 0', transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.s})`}}>
        {layers.map((layer, i) => <Layer key={`${layer.file}-${i}`} layer={layer} stage={{w: W, h: H}} portrait={portrait} from={i === 0 && !layer.at ? start - 6 : layer.at ? moment(layer.at) : start} until={layer.until ? moment(layer.until) : undefined} />)}
      </div>
    </div>
  );
};

const Layer = ({layer, stage, portrait, from, until}: {layer: MediaLayer; stage: {w: number; h: number}; portrait: boolean; from: number; until?: number}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const fadeIn = useProgress(from, from + 9);
  const fadeOut = until === undefined ? 1 : 1 - useProgress(until - 9, until);
  if (frame < from - 1 || (until !== undefined && frame >= until)) return null;

  const g = layerGeometry(layer, stage, portrait);
  const media: React.CSSProperties = {position: 'absolute', left: g.media.x, top: g.media.y, width: g.media.w, height: g.media.h};
  const video = layer.kind === 'video' || /\.(mp4|mov|webm|m4v)$/i.test(layer.file);

  return (
    <div style={{position: 'absolute', left: g.rect.x, top: g.rect.y, width: g.rect.w, height: g.rect.h, overflow: 'hidden', opacity: fadeIn * fadeOut}}>
      <div style={{position: 'absolute', left: g.shown.x, top: g.shown.y, width: g.shown.w, height: g.shown.h, overflow: 'hidden'}}>
        {video ? (
          <Sequence from={from} layout="none">
            <OffthreadVideo src={fileSrc(layer.file)} startFrom={Math.round((layer.startAt ?? 0) * fps)} muted style={media} />
          </Sequence>
        ) : (
          <Img src={fileSrc(layer.file)} style={media} />
        )}
      </div>
    </div>
  );
};
