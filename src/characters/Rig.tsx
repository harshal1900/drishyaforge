// Draws one validated rig in a pose. Only shapes and atlas sprites become SVG: a rig cannot add markup or links.
import {useEffect, useState} from 'react';
import {cancelRender, continueRender, delayRender} from 'remotion';

type Shape = {kind: 'rect' | 'ellipse' | 'path'; x?: number; y?: number; w?: number; h?: number; r?: number; d?: string; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number};
type Sprite = {atlas: string; name: string; anchor?: {x: number; y: number}; scale?: number};
type Drawable = {shapes?: Shape[]; sprite?: Sprite};
export type RigData = {
  id: string; size: {width: number; height: number}; parts: (Drawable & {id: string; role?: string})[];
  atlases?: {id: string; assetId: string; width: number; height: number; sprites: Record<string, {x: number; y: number; w: number; h: number}>}[];
  eyes?: Record<string, Drawable>; mouths?: Record<string, Drawable>;
};
export type Pose = {parts: {part: RigData['parts'][number]; matrix: number[]}[]; anchors: Record<string, {x: number; y: number}>; eyes: string; mouth: string};

export const Shapes = ({shapes = [], palette = {}}: {shapes?: Shape[]; palette?: Record<string, string>}) => (
  <>
    {shapes.map((s, i) => {
      const paint = (v: string | undefined, or: string) => (v === undefined ? or : v.startsWith('$') ? palette[v.slice(1)] : v);
      const look = {fill: paint(s.fill, 'none'), stroke: paint(s.stroke, 'none'), strokeWidth: s.strokeWidth, opacity: s.opacity, strokeLinejoin: 'round' as const};
      if (s.kind === 'path') return <path key={i} d={s.d} {...look} />;
      if (s.kind === 'ellipse') return <ellipse key={i} cx={s.x! + s.w! / 2} cy={s.y! + s.h! / 2} rx={s.w! / 2} ry={s.h! / 2} {...look} />;
      return <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} rx={s.r} {...look} />;
    })}
  </>
);

/** SVG images do not hold a frame back on their own, so wait for each atlas before drawing it. */
const useLoaded = (urls: string[]) => {
  const key = urls.join('\n');
  const [handle] = useState(() => (key ? delayRender('rig atlas') : null));
  useEffect(() => {
    if (handle === null) return;
    Promise.all(key.split('\n').map((url) => { const image = new Image(); image.src = url; return image.decode(); }))
      .then(() => continueRender(handle))
      .catch((error) => cancelRender(error));
  }, [key, handle]);
};

/** `atlasSrc` turns an asset id into a staged file's URL. `children` draws things held, in rig coordinates. */
export const Rig = ({rig, pose, palette, atlasSrc, children}: {rig: RigData; pose: Pose; palette: Record<string, string>; atlasSrc: (assetId: string) => string; children?: React.ReactNode}) => {
  useLoaded((rig.atlases ?? []).map((a) => atlasSrc(a.assetId)));
  const draw = (d: Drawable | undefined) => {
    if (!d) return null;
    const atlas = d.sprite && rig.atlases?.find((a) => a.id === d.sprite!.atlas);
    const cell = atlas?.sprites[d.sprite!.name];
    const scale = d.sprite?.scale ?? 1;
    return (
      <>
        {atlas && cell && (
          <svg x={-(d.sprite!.anchor?.x ?? 0) * scale} y={-(d.sprite!.anchor?.y ?? 0) * scale} width={cell.w * scale} height={cell.h * scale} viewBox={`${cell.x} ${cell.y} ${cell.w} ${cell.h}`}>
            <image href={atlasSrc(atlas.assetId)} width={atlas.width} height={atlas.height} />
          </svg>
        )}
        <Shapes shapes={d.shapes} palette={palette} />
      </>
    );
  };
  return (
    <svg viewBox={`0 0 ${rig.size.width} ${rig.size.height}`} preserveAspectRatio="xMidYMax meet" width="100%" height="100%" style={{overflow: 'visible'}}>
      {pose.parts.map(({part, matrix}) => (
        <g key={part.id} transform={`matrix(${matrix.join(' ')})`}>
          {draw(part)}
          {part.role?.startsWith('eye') && draw(rig.eyes?.[pose.eyes])}
          {part.role === 'mouth' && draw(rig.mouths?.[pose.mouth])}
        </g>
      ))}
      {children}
    </svg>
  );
};
