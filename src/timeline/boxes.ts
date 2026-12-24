// Where each layer is on screen at one moment, for selection handles and dragging in a preview. It follows the
// same rules as Layers.tsx. No React or Remotion here.
import {breakLines} from '../../engine/text-break.mjs';
import {captionBand, captionLine, captionScale, isKeyGraphic, layerBox, mediaGeometry, reframe, safeArea, textOverflows, toPixels, WHOLE, wrapCues} from './layout.ts';
import {layerAnim, REST} from './motion.ts';
import {cuesFor, sceneFrames, totalFrames} from './plan.ts';
import type {Box, Doc, Format, Size} from './types.ts';

const round = (n: number) => Math.round(n * 1000) / 1000;
const rounded = (b: Box): Box => ({x: round(b.x), y: round(b.y), w: round(b.w), h: round(b.h)});
const meet = (a: Box, b: Box) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const within = (a: Box, b: Box) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5;
// Layers drawn as one block of text filling their box, and the padding their frame takes from it.
const BLOCK_TEXT: Record<string, number> = {title: 0, text: 0, kinetic: 0, callout: 40};

/** The caption on screen at `time`, divided into lines as the renderer divides it (an estimate for spaced scripts). */
const captionAt = (doc: Doc, format: Format, size: Size, time: number) => {
  const settings = doc.brief.captions;
  const perLine = captionLine(format, size, settings);
  const cue = wrapCues(cuesFor(doc), perLine).find((c) => time >= c.start && time < c.end);
  return cue ? {text: cue.text, lines: breakLines(cue.text, perLine), box: rounded(toPixels(captionBand(format, size, captionScale(settings?.size), settings?.position), size))} : null;
};

/**
 * `time` is seconds on the edited timeline; `size` is the drawing canvas of the format (short side 1080).
 * Layers come back in drawing order, so the last one that contains a point is the one on top. Pixel values are
 * canvas pixels; multiply by the player's shown width over `canvas.width`. Scene transitions and camera zoom
 * move the picture, not these boxes.
 */
export const layerFrames = (doc: Doc, {format, time, size}: {format: Format; time: number; size: Size}) => {
  const fps = doc.timeline.fps;
  const frame = Math.min(Math.max(0, totalFrames(doc) - 1), Math.max(0, Math.floor(time * fps + 1e-6)));
  const entry = sceneFrames(doc).find((s) => frame >= s.from && frame < s.from + s.frames);
  if (!entry) return {sceneId: null, sceneTime: 0, canvas: size, caption: null, layers: []};
  const {scene, frames} = entry;
  const local = frame - entry.from;
  const captions = doc.brief.captions?.enabled !== false && captionScale(doc.brief.captions?.size);
  const caption = captionAt(doc, format, size, frame / fps);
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
      const g = mediaGeometry({width: asset?.width || rect.w, height: asset?.height || rect.h}, rect, {fit: layer.fit ?? (layer.type === 'logo' ? 'contain' : 'cover'), crop: view.crop, focus: view.focus});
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
      ...(pad !== undefined && layer.text ? {textOverflow: textOverflows(layer.text, {w: rect.w - pad, h: rect.h - pad}, layer.style?.size)} : {}),
      opacity: round((layer.opacity ?? 1) * anim.opacity), crop: view.crop ?? WHOLE, focus: view.focus,
      keptSafe: isKeyGraphic(layer),
      /** True when the safe edges or the caption strip moved the box from where the document puts it. */
      moved: !!asked && (['x', 'y', 'w', 'h'] as const).some((k) => Math.abs(asked[k] - box[k]) > 1e-6),
    }];
  });
  return {sceneId: scene.id, sceneTime: round(local / fps), canvas: size, caption, layers};
};
