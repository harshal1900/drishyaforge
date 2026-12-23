// The pixel size and frame rate a render of a document will have.
import {readFileSync} from 'node:fs';
import {RESOLUTIONS, resolutionScale} from './style.mjs';

export const PREVIEW_SCALE = 0.6;
const canvases = () => JSON.parse(readFileSync(new URL('../config/studio.json', import.meta.url), 'utf8')).output.formats;

/** A document may give one frame shape its own size; layout follows it. */
export const canvasSize = (format, doc) => doc?.brief?.export?.sizes?.[format] ?? canvases()[format];
export const renderScale = (doc, quality = 'final') => (quality === 'preview' ? PREVIEW_SCALE : resolutionScale(doc.brief.export?.resolution));
/** H.264 needs even sides. The renderer narrows the canvas until they are (as Remotion does), stills included. */
export const evenCanvas = ({width, height}, scale) => {
  const even = (side) => { while (Math.round(side * scale) % 2) side--; return side; };
  return {width: even(width), height: even(height)};
};
export const outputSettings = (doc, format, quality = 'final') => {
  const scale = renderScale(doc, quality), {width, height} = evenCanvas(canvasSize(format, doc), scale);
  return {width: Math.round(width * scale), height: Math.round(height * scale), fps: doc.timeline.fps, resolution: doc.brief.export?.resolution ?? '1080p'};
};
export const resolutionPresets = () => RESOLUTIONS.map(({id, label, scale}) => ({id, label, sizes: Object.fromEntries(Object.entries(canvases()).map(([format, c]) => [format, {width: Math.round(c.width * scale), height: Math.round(c.height * scale)}]))}));
