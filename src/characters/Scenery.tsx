// A set's layers by depth: background and props behind the actors, foreground and light washes in front.
import {AbsoluteFill, Img, useVideoConfig} from 'remotion';
// @ts-ignore plain JavaScript module shared with Node
import {cameraTransform} from '../../engine/rig-pose.mjs';
// @ts-ignore plain JavaScript module shared with Node
import {DEPTHS} from '../../engine/rig-stage.mjs';
import {fileSrc} from '../timeline/source';
import {Shapes} from './Rig';

export type SetItem = {id?: string; depth?: number; color?: string; assetId?: string; at?: {x: number; y: number}; size?: {w: number; h: number}; view?: {width: number; height: number}; shapes?: React.ComponentProps<typeof Shapes>['shapes']};
export type SetData = {background?: SetItem[]; props?: SetItem[]; foreground?: SetItem[]; lighting?: {color: string; opacity?: number; blend?: 'multiply' | 'screen' | 'soft-light'}[]};
export type View = {scale: number; x: number; y: number};

export const cameraStyle = (view: View, depth: number): React.CSSProperties => {
  const c = cameraTransform(view, depth);
  return c.scale === 1 ? {} : {transform: `translate(${c.x}%, ${c.y}%) scale(${c.scale})`};
};

type Props = {set: SetData; groups: ('background' | 'props' | 'foreground')[]; view: View; files: Record<string, string>; held?: string[]; moved?: Record<string, {x: number; y: number}>};

/** `held` props are drawn by whoever holds them; `moved` ones sit where they were last put down. */
export const Scenery = ({set, groups, view, files, held = [], moved = {}}: Props) => {
  const {width, height} = useVideoConfig();
  return (
    <>
      {groups.flatMap((group) => (set[group] ?? []).map((item, i) => {
        if (item.id && held.includes(item.id)) return null;
        if (item.assetId && !files[item.assetId]) throw new Error(`No staged file for asset "${item.assetId}"`);
        const at = (item.id && moved[item.id]) || item.at;
        // Without a place and size a picture fills the frame; with them it is centred on the place.
        const w = (item.size?.w ?? 1) * width, h = (item.size?.h ?? 1) * height;
        const box: React.CSSProperties = {position: 'absolute', left: (at?.x ?? 0.5) * width - w / 2, top: (at?.y ?? 0.5) * height - h / 2, width: w, height: h, background: item.color};
        const inside = item.view ?? {width: 100, height: 100};
        return (
          <AbsoluteFill key={`${group}-${i}`} style={cameraStyle(view, item.depth ?? DEPTHS[group])}>
            <div style={box}>
              {item.assetId && <Img src={fileSrc(files[item.assetId])} style={{width: '100%', height: '100%', objectFit: 'cover'}} />}
              {item.shapes && <svg viewBox={`0 0 ${inside.width} ${inside.height}`} preserveAspectRatio="none" width="100%" height="100%" style={{position: 'absolute', left: 0, top: 0}}><Shapes shapes={item.shapes} /></svg>}
            </div>
          </AbsoluteFill>
        );
      }))}
    </>
  );
};

export const Lighting = ({set}: {set: SetData}) => (
  <>{(set.lighting ?? []).map((l, i) => <AbsoluteFill key={i} style={{background: l.color, opacity: l.opacity ?? 0.2, mixBlendMode: l.blend ?? 'multiply'}} />)}</>
);
