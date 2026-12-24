// Where things go in each shape. No React or Remotion here, so it can be tested directly.
import {breakLines, hasUnspaced, textUnits, textWidth} from '../../engine/text-break.mjs';
import type {Box, Cue, Format, Layer, Size} from './types.ts';

export const WHOLE: Box = {x: 0, y: 0, w: 1, h: 1};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// Edges as fractions. Phone apps put their own buttons and text over the bottom fifth and right edge of 9:16.
const EDGES: Record<Format, {top: number; bottom: number; left: number; right: number}> = {
  landscape: {top: 0.05, bottom: 0.06, left: 0.05, right: 0.05},
  portrait: {top: 0.05, bottom: 0.05, left: 0.06, right: 0.06},
  vertical: {top: 0.09, bottom: 0.18, left: 0.07, right: 0.13},
  square: {top: 0.06, bottom: 0.06, left: 0.06, right: 0.06},
};
export const safeArea = (format: Format): Box => {
  const e = EDGES[format];
  return {x: e.left, y: e.top, w: 1 - e.left - e.right, h: 1 - e.top - e.bottom};
};

/** `scale` is brief.captions.size, kept within what the strip can hold. */
export const captionScale = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? clamp(value, 0.5, 2) : 1);
export const captionSize = (format: Format, scale = 1) => Math.round(({landscape: 46, portrait: 46, vertical: 52, square: 42})[format] * scale);
const CAPTION_LINES = 2;
/** The strip of the safe area that belongs to captions: at the bottom unless the document moves them. */
export const captionBand = (format: Format, size: Size, scale = 1, position: string = 'bottom'): Box => {
  const safe = safeArea(format);
  const h = (CAPTION_LINES * captionSize(format, scale) * 1.3 + 32) / size.height;
  const y = position === 'top' ? safe.y : position === 'middle' ? safe.y + (safe.h - h) / 2 : safe.y + safe.h - h;
  return {x: safe.x, y, w: safe.w, h};
};

/**
 * Where key graphics may be. With captions on, their strip is excluded, so the two do not overlap unless a layer
 * is scaled or rotated by hand. `captions` is false, true, or the caption size scale.
 */
export const contentArea = (format: Format, size: Size, captions: boolean | number, position: string = 'bottom'): Box => {
  const safe = safeArea(format);
  // Captions in the middle leave nowhere to keep clear of, so graphics may share that space.
  if (!captions || position === 'middle') return safe;
  const band = captionBand(format, size, captions === true ? 1 : captions, position);
  if (position !== 'top') return {...safe, h: band.y - 0.012 - safe.y};
  const y = band.y + band.h + 0.012;
  return {...safe, y, h: safe.y + safe.h - y};
};

/** Moves a box inside an area, shrinking it only when it is larger than the area. */
export const fitInto = (box: Box, area: Box): Box => {
  const w = Math.min(box.w, area.w), h = Math.min(box.h, area.h);
  return {x: clamp(box.x, area.x, area.x + area.w - w), y: clamp(box.y, area.y, area.y + area.h - h), w, h};
};

const DRAWN_KEY = ['text', 'title', 'kinetic', 'callout', 'lowerThird', 'cta', 'endCard', 'diagram', 'character', 'logo'];
/** Layers that must stay readable. A contained picture (a screen recording, a product shot) counts; a full-bleed one does not. */
export const isKeyGraphic = (layer: Layer) => DRAWN_KEY.includes(layer.type) || ((layer.type === 'video' || layer.type === 'image') && layer.fit === 'contain');

const DEFAULTS: Record<string, {wide: Box; tall: Box}> = {
  title: {wide: {x: 0.1, y: 0.12, w: 0.8, h: 0.3}, tall: {x: 0.07, y: 0.12, w: 0.8, h: 0.26}},
  kinetic: {wide: {x: 0.1, y: 0.28, w: 0.8, h: 0.42}, tall: {x: 0.07, y: 0.3, w: 0.8, h: 0.34}},
  text: {wide: {x: 0.14, y: 0.4, w: 0.72, h: 0.3}, tall: {x: 0.08, y: 0.42, w: 0.8, h: 0.26}},
  callout: {wide: {x: 0.6, y: 0.16, w: 0.32, h: 0.18}, tall: {x: 0.1, y: 0.14, w: 0.7, h: 0.12}},
  lowerThird: {wide: {x: 0.05, y: 0.66, w: 0.46, h: 0.16}, tall: {x: 0.07, y: 0.58, w: 0.74, h: 0.11}},
  cta: {wide: {x: 0.3, y: 0.66, w: 0.4, h: 0.14}, tall: {x: 0.12, y: 0.62, w: 0.68, h: 0.1}},
  endCard: {wide: WHOLE, tall: WHOLE},
  diagram: {wide: {x: 0.08, y: 0.22, w: 0.84, h: 0.5}, tall: {x: 0.08, y: 0.16, w: 0.8, h: 0.56}},
  character: {wide: {x: 0.36, y: 0.24, w: 0.28, h: 0.62}, tall: {x: 0.2, y: 0.34, w: 0.56, h: 0.46}},
  logo: {wide: {x: 0.82, y: 0.05, w: 0.13, h: 0.12}, tall: {x: 0.66, y: 0.09, w: 0.2, h: 0.08}},
};

const isTall = (format: Format) => format === 'portrait' || format === 'vertical';

/**
 * The box, crop and focus of a layer in one shape. A per-format override wins. Without one, a column made for a
 * wide frame (side by side) becomes a row in a tall frame, so it is not squeezed into a strip.
 */
export const reframe = (layer: Layer, format: Format) => {
  const over = layer.formats?.[format];
  let box = over?.box;
  if (!box && layer.box) {
    const b = layer.box;
    box = isTall(format) && b.w <= 0.6 && b.h >= 0.6 && b.w < 1 ? {x: 0, y: b.x, w: 1, h: b.w} : b;
  }
  return {box, crop: over?.crop ?? layer.crop ?? WHOLE, focus: over?.focus ?? layer.focus ?? {x: 0.5, y: 0.5}, scale: over?.scale ?? layer.scale ?? 1, rotation: over?.rotation ?? layer.rotation ?? 0};
};

/** The final box of a layer: responsive default, then kept inside the safe edges and clear of captions if it matters. */
export const layerBox = (layer: Layer, format: Format, size: Size, captions: boolean | number, position?: string): Box => {
  const box = reframe(layer, format).box ?? DEFAULTS[layer.type]?.[isTall(format) ? 'tall' : 'wide'] ?? WHOLE;
  return isKeyGraphic(layer) ? fitInto(box, contentArea(format, size, captions, position)) : box;
};

export const toPixels = (box: Box, size: Size): Box => ({x: box.x * size.width, y: box.y * size.height, w: box.w * size.width, h: box.h * size.height});

/**
 * How a source sits in its rectangle. `focus` is a point of the whole source that cover framing keeps as near the
 * middle as the edges allow. `shown` is the visible frame and `media` the whole source behind it, in pixels.
 */
export const mediaGeometry = (source: Size, rect: Box, {fit = 'cover', crop = WHOLE, focus = {x: 0.5, y: 0.5}}: {fit?: string; crop?: Box; focus?: {x: number; y: number}} = {}) => {
  const aspect = (source.width * crop.w) / (source.height * crop.h);
  const w = fit === 'contain' ? Math.min(rect.w, rect.h * aspect) : Math.max(rect.w, rect.h * aspect);
  const h = w / aspect;
  const place = (room: number, length: number, at: number) => (length <= room ? (room - length) / 2 : clamp(room / 2 - clamp(at, 0, 1) * length, room - length, 0));
  return {
    shown: {x: place(rect.w, w, (focus.x - crop.x) / crop.w), y: place(rect.h, h, (focus.y - crop.y) / crop.h), w, h},
    media: {x: (-crop.x * w) / crop.w, y: (-crop.y * h) / crop.h, w: w / crop.w, h: h / crop.h},
  };
};

const CHAR = 0.56; // average glyph width of the bundled sans faces, in em

/** The width of a piece of text in em: from the fonts' own metrics when the caller has them. */
export type Measure = (text: string) => number;
/** How much a line holds: `perLine` in the units of `widthOf` and `space`. */
export type Wrap = {perLine: number; widthOf: Measure; space: number};
const estimate = (perLine: number): Wrap => ({perLine, widthOf: textWidth, space: 1});
const room = (pixels: number, size: number, measure?: Measure): Wrap =>
  (measure ? {perLine: Math.max(0, pixels / size), widthOf: measure, space: measure(' ')} : estimate(Math.floor(pixels / (size * CHAR))));
const lines = (text: string, w: Wrap) => breakLines(text, w.perLine, w.widthOf, w.space);
const widest = (text: string, w: Wrap) => Math.max(0, ...textUnits(text).map((u) => w.widthOf(u.text)));

/** A caption as drawn: Chinese and Japanese carry their line breaks, so the picture breaks where the estimate does. */
export const captionText = (text: string, perLine: number | Wrap) => (hasUnspaced(text) ? lines(text, typeof perLine === 'number' ? estimate(perLine) : perLine).join('\n') : text);

/** CSS that keeps the browser to the same rules: Korean breaks at spaces, Japanese and Chinese keep kinsoku. */
export const breakStyle = (text: string): {wordBreak?: 'keep-all'; lineBreak?: 'strict'} => ({
  ...(/\p{Script=Hangul}/u.test(text) ? {wordBreak: 'keep-all' as const} : {}),
  ...(hasUnspaced(text) ? {lineBreak: 'strict' as const} : {}),
});

/** The largest size up to `max` at which the text fits the rectangle. */
export const fitText = (text: string, rect: {w: number; h: number}, max: number, min = 20, lineHeight = 1.18, measure?: Measure) => {
  for (let size = max; size > min; size -= 2) {
    // A little is kept back, because the browser rounds advances and applies kerning across pieces.
    const w = room(measure ? rect.w * 0.98 : rect.w, size, measure);
    if (widest(text, w) <= w.perLine && lines(text, w).length * size * lineHeight <= rect.h) return size;
  }
  return min;
};

export const captionChars = (format: Format, size: Size, scale = 1) => Math.floor((captionBand(format, size, scale).w * size.width - 60) / (captionSize(format, scale) * CHAR));

/** Characters a caption line holds with these settings; capitals are wider, so fewer of them fit. */
export const captionLine = (format: Format, size: Size, settings: {size?: number; uppercase?: boolean} = {}) =>
  Math.floor(captionChars(format, size, captionScale(settings.size)) * (settings.uppercase ? 0.85 : 1));

/** The same as a `Wrap`: measured in the caption's own type when `measure` is given, else counted in characters. */
export const captionWrap = (format: Format, size: Size, settings: {size?: number; uppercase?: boolean} = {}, measure?: Measure): Wrap => {
  if (!measure) return estimate(captionLine(format, size, settings));
  const scale = captionScale(settings.size);
  const shown: Measure = settings.uppercase ? (t) => measure(t.toUpperCase()) : measure;
  return room(captionBand(format, size, scale).w * size.width - 60, captionSize(format, scale), shown);
};

/** The lines of one caption. */
export const captionLines = (text: string, wrap: Wrap) => lines(text, wrap);

/** Whether text at `size` (by default the smallest fitText chooses) is wider or taller than its rectangle. */
export const textOverflows = (text: string, rect: {w: number; h: number}, size = 20, lineHeight = 1.18, measure?: Measure) => {
  const w = room(rect.w, size, measure);
  return widest(text, w) > w.perLine || lines(text, w).length * size * lineHeight > rect.h;
};

/** Splits long cues so each fits two lines, sharing the time by length. */
export const wrapCues = (cues: Cue[], perLine: number | Wrap): Cue[] => {
  const wrap = typeof perLine === 'number' ? estimate(perLine) : perLine;
  return cues.flatMap((cue) => {
    const parts: string[] = [];
    let part = '';
    // A speaker's name shares the two lines.
    const speaker = cue.speaker ? (wrap.widthOf(cue.speaker) + 2 * wrap.space) / CAPTION_LINES : 0;
    const own = cue.speaker ? {...wrap, perLine: Math.max(wrap.space, wrap.perLine - (wrap.widthOf === textWidth ? Math.ceil(speaker) : speaker))} : wrap;
    for (const {text: word, space} of textUnits(cue.text)) {
      const next = part ? `${part}${space ? ' ' : ''}${word}` : word;
      if (part && lines(next, own).length > CAPTION_LINES) { parts.push(part); part = word; } else part = next;
    }
    if (part) parts.push(part);
    const total = parts.reduce((n, p) => n + p.length, 0);
    let start = cue.start, used = 0;
    return parts.map((text) => {
      used += text.length;
      const end = cue.start + ((cue.end - cue.start) * used) / total;
      const out = {...cue, start, end, text};
      start = end;
      return out;
    });
  });
};
