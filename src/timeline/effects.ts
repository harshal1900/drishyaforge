// A layer's grading, blend mode and vector mask as CSS. No React or Remotion here, so it can be tested directly.
import type {Layer} from './types.ts';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

/**
 * `grading` values run from -2 to 2 around 0. Contrast, brightness and saturation are CSS filters. Temperature has none,
 * so it is a colour matrix (`matrix`, for an SVG filter of the given id) that lifts red and lowers blue when warmer.
 */
export const gradingStyle = (grading: Layer['grading'], id: string): {filter?: string; matrix?: string} => {
  if (!grading) return {};
  const {contrast = 0, brightness = 0, saturation = 0, temperature = 0} = grading;
  const shift = clamp(temperature, -2, 2) * 0.15;
  const matrix = shift ? `${round(1 + shift)} 0 0 0 0  0 1 0 0 0  0 0 ${round(1 - shift)} 0 0  0 0 0 1 0` : undefined;
  const filter = [
    ...(matrix ? [`url(#${id})`] : []),
    ...([['contrast', contrast], ['brightness', brightness], ['saturate', saturation]] as const).filter(([, v]) => v !== 0).map(([name, v]) => `${name}(${round(Math.max(0, 1 + v))})`),
  ].join(' ');
  return {...(filter ? {filter} : {}), ...(matrix ? {matrix} : {})};
};

export const blendMode = (layer: Pick<Layer, 'blend'>) => (layer.blend?.mode && layer.blend.mode !== 'normal' ? layer.blend.mode : undefined);

const percent = (v: number) => `${round(v * 100)}%`;
const FEATHER = 0.15;

/**
 * A vector mask over the layer's box, its coordinates fractions of that box. A hard edge is a clip path; a soft one is
 * an SVG image used as a mask, its shape drawn in by the feather so the fade stays inside the box. The named shapes
 * `circle` and `rounded` are not handled here.
 */
export const vectorMask = (mask: Layer['mask']): {clipPath?: string; image?: string} => {
  if (!mask || mask === 'none' || mask === 'circle' || mask === 'rounded') return {};
  const shape: Exclude<Layer['mask'], string | undefined> = typeof mask === 'string' ? {type: mask} : mask;
  const {x, y, w, h} = shape.box ?? shape.crop ?? {x: 0, y: 0, w: 1, h: 1};
  const feather = clamp(shape.feather ?? (shape.type === 'feather' ? FEATHER : 0), 0, 1);
  const points = shape.points ?? [];
  if (!feather) {
    if (shape.type === 'ellipse') return {clipPath: `ellipse(${percent(w / 2)} ${percent(h / 2)} at ${percent(x + w / 2)} ${percent(y + h / 2)})`};
    if (shape.type === 'polygon') return {clipPath: `polygon(${points.map((p) => `${percent(p.x)} ${percent(p.y)}`).join(', ')})`};
    return {clipPath: `inset(${percent(y)} ${percent(1 - x - w)} ${percent(1 - y - h)} ${percent(x)})`};
  }
  // The viewBox is 100 units square and stretched over the box.
  const spread = round(feather * 12), inner = Math.min(spread * 2, w * 40, h * 40);
  const n = (v: number) => round(v * 100);
  const body = shape.type === 'ellipse' ? `<ellipse cx="${n(x + w / 2)}" cy="${n(y + h / 2)}" rx="${round(n(w / 2) - inner)}" ry="${round(n(h / 2) - inner)}"`
    : shape.type === 'polygon' ? `<polygon points="${points.map((p) => `${n(p.x)},${n(p.y)}`).join(' ')}"`
    : `<rect x="${round(n(x) + inner)}" y="${round(n(y) + inner)}" width="${round(n(w) - 2 * inner)}" height="${round(n(h) - 2 * inner)}"`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><filter id="f" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${spread}"/></filter>${body} fill="#fff" filter="url(#f)"/></svg>`;
  return {image: `data:image/svg+xml,${encodeURIComponent(svg)}`};
};
