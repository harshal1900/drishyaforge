// Where each layer is on screen at one moment, for selection handles and dragging in a preview. It follows the
// same rules as Layers.tsx. No React or Remotion here.
// @ts-ignore plain JavaScript module shared with Node
import {trackAt} from '../../engine/framing.mjs';
// @ts-ignore plain JavaScript module shared with Node
import {sourceSeconds} from '../../engine/ramp.mjs';
import {captionBand, captionLines, captionScale, captionWrap, isKeyGraphic, layerBox, mediaGeometry, reframe, safeArea, textOverflows, toPixels, WHOLE, wrapCues, type Measure} from './layout.ts';
import {layerAnim, REST} from './motion.ts';
import {cuesFor, sceneFrames, totalFrames} from './plan.ts';
import type {Box, Doc, Format, Size} from './types.ts';

const round = (n: number) => Math.round(n * 1000) / 1000;
const rounded = (b: Box): Box => ({x: round(b.x), y: round(b.y), w: round(b.w), h: round(b.h)});
const meet = (a: Box, b: Box) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const shared = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const within = (a: Box, b: Box) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5;
// Layers drawn as one block of text filling their box, and the padding their frame takes from it.
const BLOCK_TEXT: Record<string, number> = {title: 0, text: 0, kinetic: 0, callout: 40};

/** Widths from real fonts, when the caller has them (engine/fonts/measure.mjs). */
export type MeasureFor = (weight: number) => Measure;
const TEXT_WEIGHT: Record<string, number> = {title: 800, text: 600, kinetic: 800, callout: 700};
// Drawn layers that are words or solid shapes, so covering one with another hides something.
const SOLID = ['text', 'title', 'kinetic', 'callout', 'lowerThird', 'cta', 'endCard', 'diagram', 'logo'];

/** The caption on screen at `time`, divided into lines as the renderer divides it. */
const captionAt = (doc: Doc, format: Format, size: Size, time: number, measure?: MeasureFor) => {
  const settings = doc.brief.captions;
  const wrap = captionWrap(format, size, settings, measure?.(settings?.weight ?? 700));
  const cue = wrapCues(cuesFor(doc), wrap).find((c) => time >= c.start && time < c.end);
  return cue ? {text: cue.text, lines: captionLines(cue.text, wrap), box: rounded(toPixels(captionBand(format, size, captionScale(settings?.size), settings?.position), size))} : null;
};

/**
 * `time` is seconds on the edited timeline; `size` is the drawing canvas of the format (short side 1080).
 * Layers come back in drawing order, so the last one that contains a point is the one on top. Pixel values are
 * canvas pixels; multiply by the player's shown width over `canvas.width`. Scene transitions and camera zoom
 * move the picture, not these boxes.
 */
export const layerFrames = (doc: Doc, {format, time, size, measure}: {format: Format; time: number; size: Size; measure?: MeasureFor}) => {
  const fps = doc.timeline.fps;
  const frame = Math.min(Math.max(0, totalFrames(doc) - 1), Math.max(0, Math.floor(time * fps + 1e-6)));
  const entry = sceneFrames(doc).find((s) => frame >= s.from && frame < s.from + s.frames);
  if (!entry) return {sceneId: null, sceneTime: 0, canvas: size, caption: null, layers: [], problems: [] as Problem[]};
  const {scene, frames} = entry;
  const local = frame - entry.from;
  const captions = doc.brief.captions?.enabled !== false && captionScale(doc.brief.captions?.size);
  const caption = captionAt(doc, format, size, frame / fps, measure);
  /** Where the recorded subjects (detected or supplied) sit on the canvas now. */
  const subjects: {layerId: string; index: number; box: Box}[] = [];
  const safe = toPixels(safeArea(format), size);
  const layers = (scene.layers ?? []).flatMap((layer, index) => {
    const at = Math.round((layer.at ?? 0) * fps);
    const slot = Math.min(frames - at, layer.duration === undefined ? frames - at : Math.round(layer.duration * fps));
    if (slot <= 0 || local < at || local >= at + slot) return [];
    const view = reframe(layer, format);
    const box = layerBox(layer, format, size, captions, doc.brief.captions?.position);
    const rect = toPixels(box, size);
    const anim = layerAnim(layer, (local - at) / fps, slot / fps);
    const scale = anim.scale * view.scale;
    // CSS applies scale and rotation about the centre of the box, then the animation's offset.
    const centre = {x: rect.x + rect.w / 2 + anim.dx * rect.w, y: rect.y + rect.h / 2 + anim.dy * rect.h};
    const angle = (view.rotation * Math.PI) / 180;
    const w = rect.w * scale, h = rect.h * scale;
    const bw = Math.abs(w * Math.cos(angle)) + Math.abs(h * Math.sin(angle)), bh = Math.abs(w * Math.sin(angle)) + Math.abs(h * Math.cos(angle));
    const media = layer.type === 'video' || layer.type === 'image' || layer.type === 'logo';
    let content = rect;
    if (media) {
      const asset = doc.assets.find((a) => a.id === layer.assetId);
      // The source second on screen, as Layers.tsx reads it.
      const second = layer.type !== 'video' ? 0 : layer.freezeAt ?? (layer.in ?? 0) + sourceSeconds(layer, (local - at) / fps);
      const focus = (!layer.formats?.[format]?.focus && trackAt(layer.focusTrack, second)) || view.focus;
      const g = mediaGeometry({width: asset?.width || rect.w, height: asset?.height || rect.h}, rect, {fit: layer.fit ?? (layer.type === 'logo' ? 'contain' : 'cover'), crop: view.crop, focus});
      const kept = layer.subjects?.length ? trackAt(layer.subjects, second) : undefined;
      if (kept) {
        const left = Math.max(rect.x, rect.x + g.shown.x + g.media.x + kept.x * g.media.w), top = Math.max(rect.y, rect.y + g.shown.y + g.media.y + kept.y * g.media.h);
        const right = Math.min(rect.x + rect.w, rect.x + g.shown.x + g.media.x + (kept.x + kept.w) * g.media.w), bottom = Math.min(rect.y + rect.h, rect.y + g.shown.y + g.media.y + (kept.y + kept.h) * g.media.h);
        if (right > left && bottom > top) subjects.push({layerId: layer.id, index, box: {x: left, y: top, w: right - left, h: bottom - top}});
      }
      const x = Math.max(0, g.shown.x), y = Math.max(0, g.shown.y);
      content = {x: rect.x + x, y: rect.y + y, w: Math.min(rect.w, g.shown.x + g.shown.w) - x, h: Math.min(rect.h, g.shown.y + g.shown.h) - y};
    }
    const asked = view.box;
    const bounds = {x: centre.x - bw / 2, y: centre.y - bh / 2, w: bw, h: bh};
    const pad = BLOCK_TEXT[layer.type];
    return [{
      layerId: layer.id, type: layer.type, index, box: rounded(box), rect: rounded(rect), content: rounded(content),
      transform: {centreX: round(centre.x), centreY: round(centre.y), width: round(w), height: round(h), scale: view.scale, rotation: view.rotation},
      bounds: rounded(bounds),
      /** For key graphics once at rest: past the safe edges, or over the caption now showing (scale or rotation can do either). */
      outsideSafe: isKeyGraphic(layer) && anim === REST && !within(bounds, safe),
      coversCaption: isKeyGraphic(layer) && !!caption && meet(bounds, caption.box),
      ...(pad !== undefined && layer.text ? {textOverflow: textOverflows(layer.text, {w: rect.w - pad, h: rect.h - pad}, layer.style?.size, 1.18, measure?.(layer.style?.weight ?? TEXT_WEIGHT[layer.type]))} : {}),
      atRest: anim === REST,
      opacity: round((layer.opacity ?? 1) * anim.opacity), crop: view.crop ?? WHOLE, focus: view.focus,
      keptSafe: isKeyGraphic(layer),
      /** True when the safe edges or the caption strip moved the box from where the document puts it. */
      moved: !!asked && (['x', 'y', 'w', 'h'] as const).some((k) => Math.abs(asked[k] - box[k]) > 1e-6),
    }];
  });
  // Words or cards on top of one another, or over the subject of a picture beneath them.
  const solid = layers.filter((l) => SOLID.includes(l.type) && l.atRest && l.opacity > 0);
  const problems: Problem[] = [];
  const found = (code: string, layerId?: string, other?: string) => problems.push({code, ...(layerId ? {layerId} : {}), ...(other ? {other} : {})});
  solid.forEach((l, i) => {
    for (const other of solid.slice(i + 1)) if (meet(l.bounds, other.bounds)) found('LAYERS_OVERLAP', l.layerId, other.layerId);
    // A sliver of overlap is not reported: a tenth of the subject is.
    for (const s of subjects) if (l.type !== 'logo' && l.index > s.index && shared(l.bounds, s.box) > 0.1 * s.box.w * s.box.h) found('SUBJECT_COVERED', l.layerId, s.layerId);
  });
  for (const l of layers) {
    if (l.outsideSafe) found('OUTSIDE_SAFE_AREA', l.layerId);
    if (l.coversCaption) found('COVERS_CAPTION', l.layerId);
    if (l.textOverflow) found('TEXT_OVERFLOWS', l.layerId);
  }
  if (caption) {
    if (caption.lines.length > 2) found('CAPTION_TOO_LONG');
    for (const s of subjects) if (shared(caption.box, s.box) > 0.1 * s.box.w * s.box.h) found('CAPTION_COVERS_SUBJECT', undefined, s.layerId);
  }
  return {sceneId: scene.id, sceneTime: round(local / fps), canvas: size, caption, layers, problems};
};

export type Problem = {code: string; layerId?: string; other?: string};

/**
 * The problems of a whole video in one shape, each once with the first moment it shows: looked at in the middle of
 * every caption and at three moments of every scene.
 */
export const layoutProblems = (doc: Doc, {format, size, measure}: {format: Format; size: Size; measure?: MeasureFor}) => {
  const fps = doc.timeline.fps;
  const times = [
    ...sceneFrames(doc).flatMap((s) => [0.4, 0.7, 0.95].map((p) => (s.from + s.frames * p) / fps)),
    ...cuesFor(doc).map((c) => (c.start + c.end) / 2),
  ].sort((a, b) => a - b).slice(0, 2000);
  const seen = new Map<string, Problem & {sceneId: string | null; time: number}>();
  for (const time of times) {
    const at = layerFrames(doc, {format, time, size, measure});
    for (const p of at.problems) {
      const key = `${at.sceneId}|${p.code}|${p.layerId ?? ''}|${p.other ?? ''}`;
      if (!seen.has(key)) seen.set(key, {...p, sceneId: at.sceneId, time: round(time)});
    }
  }
  return [...seen.values()];
};
