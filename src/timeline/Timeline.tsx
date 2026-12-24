// Draws a project document (engine/schema.mjs). `picture` mode draws one self-contained scene slice or the whole
// timeline without sound; `audio` mode plays only the sound; `all` does both, for previewing in Remotion Studio.
import {Fragment, useEffect, useState} from 'react';
import {AbsoluteFill, continueRender, delayRender, cancelRender, Freeze, Sequence, useCurrentFrame, useVideoConfig, type CalculateMetadataFunction} from 'remotion';
// @ts-ignore plain JavaScript module shared with Node
import {cameraAt, persistentState, propState, sceneActions} from '../../engine/rig-pose.mjs';
// @ts-ignore plain JavaScript module shared with Node
import {cinematicProblems, setFor} from '../../engine/rig-stage.mjs';
import {actorBox, carryOf} from '../characters/Actor';
import {cameraStyle, Lighting, Scenery, type SetData, type View} from '../characters/Scenery';
import {Soundtrack} from './Soundtrack';
import {narrationTimes} from './audio';
import {BRAND_FONT, family, fontFamily, palette, pick} from './brand';
import {blendMode} from './effects';
import {LayerView} from './Layers';
import {textDirection} from './direction';
import {breakStyle, captionBand, captionScale, captionSize, captionText, captionWrap, toPixels, wrapCues} from './layout';
import {MeasureContext, useCanvasMeasure, useMeasure} from './measure';
import {transitionStyle} from './motion';
import {crossfadeInto, cuesFor, sceneFrames, totalFrames} from './plan';
import {fileSrc} from './source';
import type {Cue, Doc, Format, Scene} from './types';

/** Layers that are part of the pictured world, which the camera moves. */
const WORLD = ['color', 'video', 'image', 'particles', 'character'];

export type TimelineProps = {
  doc: Doc; format: Format;
  /** Asset id to path inside the public folder, or, for a player, to a URL. */
  files: Record<string, string>;
  /** Bundled faces this video's text needs (engine/fonts), as paths inside the public folder. */
  fonts?: FontFaceSpec[];
  mode?: 'all' | 'picture' | 'audio';
  /** Given with a scene slice: cues relative to the scene, and its exact length in frames. */
  cues?: Cue[]; frames?: number;
  /** Given with a slice that crossfades in: the scene it fades from and that scene's length. */
  outgoing?: {scene: Scene; frames: number};
  /** One kind of sound on its own, for a stem. */
  stem?: 'source' | 'narration' | 'music' | 'sfx';
  /** Set for a final render: a cinematic project with stand-in backgrounds or preview mouths is refused. */
  final?: boolean;
  /** Given with a scene slice when there is a progress bar: its first frame and the length of the whole video. */
  progress?: {from: number; total: number};
};

export type FontFaceSpec = {family: string; file: string; weight?: string; unicodeRange?: string};

export const emptyTimeline: TimelineProps = {doc: {brief: {}, assets: [], timeline: {fps: 30, scenes: []}, audio: {}}, format: 'landscape', files: {}};

export const timelineMetadata: CalculateMetadataFunction<TimelineProps> = ({props}) => ({
  durationInFrames: Math.max(1, props.frames ?? totalFrames(props.doc)),
  fps: props.doc.timeline.fps,
  ...props.doc.brief.export?.sizes?.[props.format],
});

const useBrandFont = (file: string | undefined) => {
  const [handle] = useState(() => (file ? delayRender('brand font') : null));
  const [ready, setReady] = useState(!file);
  useEffect(() => {
    if (handle === null || !file) return;
    new FontFace(BRAND_FONT, `url("${fileSrc(file)}")`).load()
      .then((face) => { document.fonts.add(face); setReady(true); continueRender(handle); })
      .catch((error) => cancelRender(error));
  }, [file, handle]);
  return ready;
};

/** Waits for every face before anything is drawn; a face that cannot be read stops the render. */
const useScriptFonts = (fonts: FontFaceSpec[] | undefined) => {
  const [handle] = useState(() => (fonts?.length ? delayRender('script fonts') : null));
  const [ready, setReady] = useState(!fonts?.length);
  useEffect(() => {
    if (handle === null || !fonts) return;
    Promise.all(fonts.map(({family: name, file, weight, unicodeRange}) => new FontFace(name, `url("${fileSrc(file)}")`, {...(weight ? {weight} : {}), ...(unicodeRange ? {unicodeRange} : {})}).load()))
      .then((faces) => { for (const face of faces) document.fonts.add(face); setReady(true); continueRender(handle); })
      .catch((error) => cancelRender(error));
  }, [fonts, handle]);
  return ready;
};

export const Timeline = ({doc, format, files, fonts, mode = 'all', cues, outgoing, stem, final, progress}: TimelineProps) => {
  const refused = final && mode !== 'audio' ? cinematicProblems(doc)[0] : undefined;
  if (refused) throw new Error(`Not ready for a final render: ${refused.message}`);
  const {fps} = useVideoConfig();
  const colors = palette(doc);
  const brandReady = useBrandFont(doc.brief.brand?.font ? files[doc.brief.brand.font] : undefined);
  const scriptsReady = useScriptFonts(fonts);
  // Text is measured in the loaded fonts only; until then nothing is captured and the estimate stands in.
  const measure = useCanvasMeasure(brandReady && scriptsReady, fontFamily(doc));
  return (
    <MeasureContext.Provider value={measure}>
    <AbsoluteFill style={{background: colors.background, color: colors.text, fontFamily: fontFamily(doc)}}>
      {mode !== 'audio' && sceneFrames(doc).map(({scene, from, frames}) => {
        const under = outgoing ?? crossfadeInto(doc, scene.id);
        const overlap = Math.min(frames, under?.frames ?? 0, Math.round((scene.transitionIn?.seconds ?? 0.4) * fps));
        const dissolve = !!under && scene.transitionIn?.type === 'crossfade' && overlap > 0;
        return (
          <Sequence key={scene.id} from={from} durationInFrames={frames}>
            {dissolve && (
              // The outgoing scene is held on its last frame underneath, so nothing on the timeline has to move.
              <Sequence durationInFrames={overlap} layout="none">
                <Freeze frame={under.frames - 1}><SceneView scene={under.scene} frames={under.frames} doc={doc} files={files} format={format} /></Freeze>
              </Sequence>
            )}
            {/* A short neighbour shortens the dissolve, so both sides of it end together. */}
            <SceneView scene={dissolve ? {...scene, transitionIn: {type: 'crossfade', seconds: overlap / fps}} : scene} frames={frames} doc={doc} files={files} format={format} />
          </Sequence>
        );
      })}
      {mode !== 'audio' && doc.brief.captions?.enabled !== false && <Captions cues={cues ?? cuesFor(doc)} format={format} fps={fps} settings={doc.brief.captions} colors={colors} />}
      {mode !== 'audio' && doc.brief.progressBar && <ProgressBar settings={doc.brief.progressBar} progress={progress} colors={colors} />}
      {mode !== 'picture' && <Soundtrack doc={doc} files={files} stem={stem} />}
    </AbsoluteFill>
    </MeasureContext.Provider>
  );
};

/** The thin bar along the bottom that fills as the video plays. */
const ProgressBar = ({settings, progress, colors}: {settings: NonNullable<Doc['brief']['progressBar']>; progress: TimelineProps['progress']; colors: ReturnType<typeof palette>}) => {
  const frame = useCurrentFrame();
  const {width, durationInFrames} = useVideoConfig();
  const at = (progress?.from ?? 0) + frame;
  return <div style={{position: 'absolute', zIndex: 10, left: 0, bottom: 0, height: 7, width: (width * at) / (progress?.total ?? durationInFrames), background: `linear-gradient(90deg, ${pick(settings.from, colors, '#5b8cff')}, ${pick(settings.to, colors, '#4de1ff')})`}} />;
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
  const set: SetData | undefined = setFor(doc, scene);
  const carry = carryOf(doc, scene);
  const actions = sceneActions(scene);
  const stateOf = (id: string) => persistentState(actions, id, frame / fps, carry.actors?.[id]);
  const placed = propState(scene, frame / fps, carry.props);
  const {width, height} = useVideoConfig();
  const where = (id: string) => {
    const layer = (scene.layers ?? []).find((l) => l.type === 'character' && (l.actorId ?? l.character) === id);
    if (!layer) return undefined;
    const offset = stateOf(id).offset;
    const r = actorBox(layer, offset, format, {width, height}, captions, doc);
    return {x: (r.x + r.w / 2) / width, y: (r.y + r.h * 0.3) / height};
  };
  const view: View = cameraAt(scene.camera, frame / fps, where);
  const held = (scene.layers ?? []).flatMap((l) => Object.values(stateOf(l.actorId ?? l.character ?? '').holding)) as string[];
  const index = (test: (type: string) => boolean) => { const i = (scene.layers ?? []).findIndex((l) => test(l.type)); return i < 0 ? (scene.layers ?? []).length : i; };
  const firstPicture = index((type) => type !== 'color');
  // Foreground and light sit over the actors but under titles and other screen graphics.
  const firstGraphic = index((type) => !WORLD.includes(type));
  const front = set && <><Scenery set={set} groups={['foreground']} view={view} files={files} /><Lighting set={scene.lighting ? {lighting: scene.lighting} : set} /></>;
  return (
    <AbsoluteFill style={{opacity: tr.opacity, transform: `translateX(${tr.x * 100}%) scale(${tr.scale})`, clipPath: tr.clip < 1 ? `inset(0 ${(1 - tr.clip) * 100}% 0 0)` : undefined, background: colors.background, overflow: 'hidden'}}>
      {(scene.layers ?? []).map((layer, i) => {
        // The set goes over any plain backdrop colour and under everything else.
        const backdrop = i === firstPicture && set && <Scenery set={set} groups={['background', 'props']} view={view} files={files} held={held} moved={placed} />;
        const world = WORLD.includes(layer.type) && layer.type !== 'color';
        const at = Math.round((layer.at ?? 0) * fps);
        const slot = Math.min(frames - at, layer.duration === undefined ? frames - at : Math.round(layer.duration * fps));
        const drawn = <LayerView layer={layer} scene={scene} doc={doc} files={files} format={format} colors={colors} slot={slot} captions={captions} speaking={speaking} sceneFrame={frame} />;
        return (
          <Fragment key={layer.id}>
            {backdrop}
            {i === firstGraphic && front}
            {slot > 0 && (
              <Sequence from={at} durationInFrames={slot} layout="none">
                {world && view.scale !== 1 ? <AbsoluteFill style={{...cameraStyle(view, 1), mixBlendMode: blendMode(layer)}}>{drawn}</AbsoluteFill> : drawn}
              </Sequence>
            )}
          </Fragment>
        );
      })}
      {set && firstPicture === (scene.layers ?? []).length && <Scenery set={set} groups={['background', 'props']} view={view} files={files} held={held} moved={placed} />}
      {firstGraphic === (scene.layers ?? []).length && front}
    </AbsoluteFill>
  );
};

const Captions = ({cues, format, fps, settings = {}, colors}: {cues: Cue[]; format: Format; fps: number; settings: Doc['brief']['captions']; colors: ReturnType<typeof palette>}) => {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const t = frame / fps;
  const scale = captionScale(settings.size);
  const align = settings.align ?? 'center';
  const plain = settings.background === 'none';
  const measure = useMeasure();
  const perLine = captionWrap(format, {width, height}, settings, measure(settings.weight ?? 700, settings.family));
  const cue = wrapCues(cues, perLine).find((c) => t >= c.start && t < c.end);
  if (!cue) return null;
  const band = toPixels(captionBand(format, {width, height}, scale, settings.position), {width, height});
  return (
    <div style={{position: 'absolute', left: band.x, top: band.y, width: band.w, height: band.h, display: 'flex', alignItems: settings.position === 'top' ? 'flex-start' : settings.position === 'middle' ? 'center' : 'flex-end', justifyContent: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center'}}>
      <div style={{
        direction: textDirection(cue.text), textAlign: align, fontFamily: family(settings.family), fontSize: captionSize(format, scale), fontWeight: settings.weight ?? 700, lineHeight: 1.3,
        padding: '12px 28px', borderRadius: 18, background: plain ? 'transparent' : pick(settings.background, colors, 'rgba(2,4,10,0.82)'),
        color: pick(settings.color, colors, '#fff'), textShadow: plain ? '0 2px 10px rgba(0,0,0,0.9)' : undefined, textTransform: settings.uppercase ? 'uppercase' : undefined, whiteSpace: 'pre-wrap', textWrap: 'balance', overflowWrap: 'anywhere', ...breakStyle(cue.text),
      }}>{cue.speaker && <span style={{color: pick(cue.speakerColor, colors, '#4de1ff'), marginInlineEnd: 12}}>{cue.speaker}:</span>}{captionText(cue.text, perLine)}</div>
    </div>
  );
};
