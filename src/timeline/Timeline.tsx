// Draws a project document (engine/schema.mjs). `picture` mode draws one self-contained scene slice or the whole
// timeline without sound; `audio` mode plays only the sound; `all` does both, for previewing in Remotion Studio.
import {useEffect, useState} from 'react';
import {AbsoluteFill, continueRender, delayRender, cancelRender, Sequence, staticFile, useCurrentFrame, useVideoConfig, type CalculateMetadataFunction} from 'remotion';
import {Soundtrack} from './Soundtrack';
import {narrationTimes} from './audio';
import {BRAND_FONT, fontFamily, palette} from './brand';
import {LayerView} from './Layers';
import {captionBand, captionChars, captionScale, captionSize, toPixels, wrapCues} from './layout';
import {transitionStyle} from './motion';
import {cuesFor, sceneFrames, totalFrames} from './plan';
import type {Cue, Doc, Format, Scene} from './types';

export type TimelineProps = {
  doc: Doc; format: Format;
  /** Asset id to path inside the public folder. */
  files: Record<string, string>;
  mode?: 'all' | 'picture' | 'audio';
  /** Given with a scene slice: cues relative to the scene, and its exact length in frames. */
  cues?: Cue[]; frames?: number;
};

export const emptyTimeline: TimelineProps = {doc: {brief: {}, assets: [], timeline: {fps: 30, scenes: []}, audio: {}}, format: 'landscape', files: {}};

export const timelineMetadata: CalculateMetadataFunction<TimelineProps> = ({props}) => ({
  durationInFrames: Math.max(1, props.frames ?? totalFrames(props.doc)),
  fps: props.doc.timeline.fps,
});

const useBrandFont = (file: string | undefined) => {
  const [handle] = useState(() => (file ? delayRender('brand font') : null));
  useEffect(() => {
    if (handle === null || !file) return;
    new FontFace(BRAND_FONT, `url("${staticFile(file)}")`).load()
      .then((face) => { document.fonts.add(face); continueRender(handle); })
      .catch((error) => cancelRender(error));
  }, [file, handle]);
};

export const Timeline = ({doc, format, files, mode = 'all', cues}: TimelineProps) => {
  const {fps} = useVideoConfig();
  const colors = palette(doc);
  useBrandFont(doc.brief.brand?.font ? files[doc.brief.brand.font] : undefined);
  return (
    <AbsoluteFill style={{background: colors.background, color: colors.text, fontFamily: fontFamily(doc)}}>
      {mode !== 'audio' && sceneFrames(doc).map(({scene, from, frames}) => (
        <Sequence key={scene.id} from={from} durationInFrames={frames}>
          <SceneView scene={scene} frames={frames} doc={doc} files={files} format={format} />
        </Sequence>
      ))}
      {mode !== 'audio' && doc.brief.captions?.enabled !== false && <Captions cues={cues ?? cuesFor(doc)} format={format} fps={fps} scale={captionScale(doc.brief.captions?.size)} />}
      {mode !== 'picture' && <Soundtrack doc={doc} files={files} />}
    </AbsoluteFill>
  );
};

const SceneView = ({scene, frames, doc, files, format}: {scene: Scene; frames: number; doc: Doc; files: Record<string, string>; format: Format}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const colors = palette(doc);
  const tr = transitionStyle(scene.transitionIn, frame / fps);
  // Line times within the scene, by the same rule as the captions.
  const spoken = narrationTimes({...doc, timeline: {fps, scenes: [scene]}});
  const speaking = spoken.some((n) => frame >= n.start * fps && frame < n.end * fps);
  const captions = doc.brief.captions?.enabled !== false && captionScale(doc.brief.captions?.size);
  return (
    <AbsoluteFill style={{opacity: tr.opacity, transform: `translateX(${tr.x * 100}%) scale(${tr.scale})`, clipPath: tr.clip < 1 ? `inset(0 ${(1 - tr.clip) * 100}% 0 0)` : undefined, background: colors.background, overflow: 'hidden'}}>
      {(scene.layers ?? []).map((layer) => {
        const at = Math.round((layer.at ?? 0) * fps);
        const slot = Math.min(frames - at, layer.duration === undefined ? frames - at : Math.round(layer.duration * fps));
        return slot > 0 && (
          <Sequence key={layer.id} from={at} durationInFrames={slot} layout="none">
            <LayerView layer={layer} doc={doc} files={files} format={format} colors={colors} slot={slot} captions={captions} speaking={speaking} sceneFrame={frame} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};

const Captions = ({cues, format, fps, scale}: {cues: Cue[]; format: Format; fps: number; scale: number}) => {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const t = frame / fps;
  const cue = wrapCues(cues, captionChars(format, {width, height}, scale)).find((c) => t >= c.start && t < c.end);
  if (!cue) return null;
  const band = toPixels(captionBand(format, {width, height}, scale), {width, height});
  return (
    <div style={{position: 'absolute', left: band.x, top: band.y, width: band.w, height: band.h, display: 'flex', alignItems: 'flex-end', justifyContent: 'center'}}>
      <div style={{textAlign: 'center', fontSize: captionSize(format, scale), fontWeight: 700, lineHeight: 1.3, padding: '12px 28px', borderRadius: 18, background: 'rgba(2,4,10,0.82)', color: '#fff'}}>{cue.text}</div>
    </div>
  );
};
