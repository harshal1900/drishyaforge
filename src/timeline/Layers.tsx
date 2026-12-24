// One layer of a scene: its place in this shape, its animation, and the picture, clip or drawing inside it.
import {AbsoluteFill, Freeze, Img, OffthreadVideo, useCurrentFrame, useVideoConfig} from 'remotion';
// @ts-ignore plain JavaScript module shared with Node
import {isRamped, sourceSeconds} from '../../engine/ramp.mjs';
// @ts-ignore plain JavaScript module shared with Node
import {stabiliseTransform, trackAt} from '../../engine/framing.mjs';
import {Actor} from '../characters/Actor';
import {family, type Palette} from './brand';
import {blendMode, gradingStyle, vectorMask} from './effects';
import {LegacyScene} from './Legacy';
import {layerBox, mediaGeometry, reframe, toPixels} from './layout';
import {GRADES, layerAnim, zoomAt} from './motion';
import {fileSrc} from './source';
import {Drawn} from './Text';
import type {Box, Doc, Format, Layer, Scene} from './types';

type Props = {layer: Layer; doc: Doc; files: Record<string, string>; format: Format; colors: Palette; slot: number; captions: boolean | number; speaking: boolean; sceneFrame: number; scene: Scene};

const fileOf = (files: Record<string, string>, id: string) => {
  if (!files[id]) throw new Error(`No staged file for asset "${id}"`);
  return fileSrc(files[id]);
};

export const LayerView = ({layer, doc, files, format, colors, slot, captions, speaking, sceneFrame, scene}: Props) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const size = {width, height};
  const t = frame / fps;
  const length = slot / fps;
  const rect = toPixels(layerBox(layer, format, size, captions, doc.brief.captions?.position), size);
  const view = reframe(layer, format);
  const anim = layerAnim(layer, t, length);
  const media = layer.type === 'video' || layer.type === 'image' || layer.type === 'logo';
  const brand = doc.brief.brand ?? {};
  // A circle is a true circle whatever the box shape; `rounded` matches the engine's cards.
  const clip = layer.mask === 'circle' ? 'circle(closest-side)' : layer.mask === 'rounded' ? 'inset(0 round 32px)' : undefined;
  const masking = layer.enter?.type === 'mask' && anim.reveal < 1;
  const grade = gradingStyle(layer.grading, `temperature-${layer.id}`);
  const shaped = vectorMask(layer.mask);
  const content = layer.type === 'legacy'
    ? <LegacyScene layer={layer} scene={scene} doc={doc} files={files} frames={slot} />
    : layer.type === 'character'
    ? <Actor layer={layer} scene={scene} doc={doc} files={files} format={format} captions={captions} t={sceneFrame / fps} frame={sceneFrame} />
    : media
    ? <Media layer={layer} doc={doc} files={files} format={format} rect={rect} t={t} />
    : <Drawn layer={layer} rect={rect} colors={colors} t={t} length={length} frame={sceneFrame} reveal={anim.reveal} tall={height > width}
        creator={doc.brief.style === 'creator'} speaking={speaking} brand={brand} logo={brand.logoAssetId ? files[brand.logoAssetId] : undefined} />;
  return (
    <div style={{
      position: 'absolute', left: rect.x, top: rect.y, width: rect.w, height: rect.h,
      opacity: (layer.opacity ?? 1) * anim.opacity,
      transform: `translate(${anim.dx * rect.w}px, ${anim.dy * rect.h}px) scale(${anim.scale * view.scale}) rotate(${view.rotation}deg)`,
      fontFamily: family(layer.style?.family),
      clipPath: masking ? `inset(0 ${(1 - anim.reveal) * 100}% 0 0)` : clip,
      mixBlendMode: blendMode(layer),
    }}>
      {grade.matrix && <svg width="0" height="0" style={{position: 'absolute'}}><filter id={`temperature-${layer.id}`} colorInterpolationFilters="sRGB"><feColorMatrix type="matrix" values={grade.matrix} /></filter></svg>}
      {/* Img holds the frame back until the mask is decoded. */}
      {shaped.image && <Img src={shaped.image} style={{display: 'none'}} />}
      {grade.filter || shaped.clipPath || shaped.image
        ? <AbsoluteFill style={{filter: grade.filter, clipPath: shaped.clipPath, ...(shaped.image ? {maskImage: `url("${shaped.image}")`, maskSize: '100% 100%', WebkitMaskImage: `url("${shaped.image}")`, WebkitMaskSize: '100% 100%'} : {})}}>{content}</AbsoluteFill>
        : content}
    </div>
  );
};

const Media = ({layer, doc, files, format, rect, t}: {layer: Layer; doc: Doc; files: Record<string, string>; format: Format; rect: Box; t: number}) => {
  const {fps} = useVideoConfig();
  const asset = doc.assets.find((a) => a.id === layer.assetId);
  if (!asset) throw new Error(`Layer "${layer.id}" has no asset`);
  const {crop, focus: set} = reframe(layer, format);
  // The source second on screen, which the focus and stabilisation tracks are keyed by.
  const second = layer.type !== 'video' ? 0 : layer.freezeAt ?? (layer.in ?? 0) + sourceSeconds(layer, t);
  // A focus set for this shape by hand wins over the subject track.
  const focus = (!layer.formats?.[format]?.focus && trackAt(layer.focusTrack, second)) || set;
  const fit = layer.fit ?? (layer.type === 'logo' ? 'contain' : 'cover');
  const source = {width: asset.width || rect.w, height: asset.height || rect.h};
  const g = mediaGeometry(source, rect, {fit, crop, focus});
  const zoom = zoomAt(layer.zoom, t);
  const style: React.CSSProperties = {position: 'absolute', left: g.media.x, top: g.media.y, width: g.media.w, height: g.media.h, maxWidth: 'none'};
  if (layer.stabilize) {
    const steady = stabiliseTransform(layer.stabilize.keys, second, g);
    style.transform = `translate(${steady.x}px, ${steady.y}px) scale(${steady.scale})`;
    style.transformOrigin = `${steady.origin.x}px ${steady.origin.y}px`;
  }
  // Sound is played separately (Soundtrack.tsx), so the picture is always muted here.
  const video = (trim: number, rate: number) => <OffthreadVideo src={fileOf(files, asset.id)} trimBefore={Math.round(trim * fps)} playbackRate={rate} muted style={style} />;
  return (
    <AbsoluteFill style={{overflow: 'hidden', filter: GRADES[layer.colorGrade ?? 'none'] ?? 'none'}}>
      <AbsoluteFill style={{transform: `scale(${zoom.scale})`, transformOrigin: `${zoom.x * 100}% ${zoom.y * 100}%`}}>
        <div style={{position: 'absolute', left: g.shown.x, top: g.shown.y, width: g.shown.w, height: g.shown.h, overflow: 'hidden'}}>
          {layer.type !== 'video' ? <Img src={fileOf(files, asset.id)} style={style} />
            : layer.freezeAt !== undefined ? <Freeze frame={0}>{video(layer.freezeAt, 1)}</Freeze>
            // A ramped clip shows, at each frame, the source frame its curve has reached.
            : isRamped(layer) ? <Freeze frame={0}>{video((layer.in ?? 0) + sourceSeconds(layer, t), 1)}</Freeze>
            : video(layer.in ?? 0, layer.speed ?? 1)}
        </div>
      </AbsoluteFill>
      {layer.colorGrade === 'moody' && <AbsoluteFill style={{boxShadow: 'inset 0 0 220px rgba(0,0,0,0.7)'}} />}
    </AbsoluteFill>
  );
};
