// Animation as pure functions of time. Everything is relative to a scene, so a scene renders the same on its own.
import {hasUnspaced, textUnits} from '../../engine/text-break.mjs';
import type {Anim, Layer, ZoomKey} from './types.ts';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export const ease = (name: string | undefined, t: number): number => {
  const x = clamp01(t);
  if (name === 'linear') return x;
  if (name === 'easeIn') return x ** 3;
  if (name === 'easeInOut') return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
  if (name === 'spring') return x >= 1 ? 1 : 1 - Math.exp(-7 * x) * Math.cos(9 * x);
  return 1 - (1 - x) ** 3; // easeOut
};

/** dx and dy are fractions of the layer's own box. `reveal` is how much of the content shows (typewriter, mask, words). */
export type AnimState = {opacity: number; dx: number; dy: number; scale: number; reveal: number};
export const REST: AnimState = {opacity: 1, dx: 0, dy: 0, scale: 1, reveal: 1};

/** The look at `p` of an animation: 0 is fully away, 1 is at rest. */
export const animState = (type: string, p: number): AnimState => {
  const q = 1 - p, fade = clamp01(p);
  switch (type) {
    case 'fade': return {...REST, opacity: fade};
    case 'rise': return {...REST, opacity: fade, dy: q * 0.25};
    case 'slideLeft': return {...REST, opacity: fade, dx: q * 0.35};
    case 'slideRight': return {...REST, opacity: fade, dx: -q * 0.35};
    case 'pop': return {...REST, opacity: clamp01(p * 2), scale: 0.6 + 0.4 * p};
    case 'zoomIn': return {...REST, opacity: fade, scale: 0.85 + 0.15 * p};
    case 'zoomOut': return {...REST, opacity: fade, scale: 1 + 0.15 * q};
    case 'typewriter': case 'wordByWord': case 'mask': return {...REST, reveal: clamp01(p)};
    default: return REST;
  }
};

const DEFAULT_SECONDS: Record<string, number> = {typewriter: 1.4, wordByWord: 1.2};
const lengthOf = (anim: Anim) => anim.seconds ?? DEFAULT_SECONDS[anim.type] ?? 0.45;

/** Enter and exit of a layer at `t` seconds into its slot of `length` seconds. */
export const layerAnim = (layer: Pick<Layer, 'enter' | 'exit'>, t: number, length: number): AnimState => {
  const {enter, exit} = layer;
  if (enter && enter.type !== 'none' && t < lengthOf(enter)) return animState(enter.type, ease(enter.easing, t / lengthOf(enter)));
  if (exit && exit.type !== 'none' && t > length - lengthOf(exit)) return animState(exit.type, ease(exit.easing, (length - t) / lengthOf(exit)));
  return REST;
};

/**
 * A transition plays inside the incoming scene, over the brand background. It never looks at the previous scene,
 * so scenes can be rendered and reused on their own.
 */
export const transitionStyle = (transition: {type: string; seconds?: number} | undefined, t: number) => {
  const none = {opacity: 1, x: 0, scale: 1, clip: 1};
  const seconds = transition?.seconds ?? 0.4;
  if (!transition || transition.type === 'cut' || seconds <= 0 || t >= seconds) return none;
  const p = ease('easeInOut', t / seconds);
  if (transition.type === 'slide') return {...none, x: 1 - p};
  if (transition.type === 'zoom') return {...none, opacity: p, scale: 1.12 - 0.12 * p};
  if (transition.type === 'wipe') return {...none, clip: p};
  return {...none, opacity: p};
};

/** Camera zoom at `t`: keys are in seconds from the layer's start; x and y are the point zoomed towards. */
export const zoomAt = (keys: ZoomKey[] | undefined, t: number) => {
  const full = (k: ZoomKey) => ({scale: Math.max(1, k.scale ?? 1), x: clamp01(k.x ?? 0.5), y: clamp01(k.y ?? 0.5)});
  if (!keys?.length) return full({t: 0});
  const sorted = [...keys].sort((a, b) => a.t - b.t);
  const next = sorted.findIndex((k) => k.t > t);
  if (next === 0) return full(sorted[0]);
  if (next < 0) return full(sorted[sorted.length - 1]);
  const a = sorted[next - 1], b = sorted[next], from = full(a), to = full(b);
  const p = ease('easeInOut', (t - a.t) / (b.t - a.t));
  return {scale: from.scale + (to.scale - from.scale) * p, x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p};
};

const bare = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/**
 * The words of a text, each flagged if it belongs to a highlighted word or phrase, and `space` if one follows it.
 * Chinese and Japanese are divided into words with their punctuation attached.
 */
export const words = (text: string, highlight: string[] = []) => {
  const units = textUnits(text, {words: true});
  const marked = new Set<number>();
  const keys = units.map((u) => bare(u.text));
  // Which unit each letter of the text belongs to, for phrases that are not divided by spaces.
  const owner = keys.flatMap((key, i) => Array<number>(key.length).fill(i));
  const all = keys.join('');
  for (const phrase of Array.isArray(highlight) ? highlight : []) {
    if (hasUnspaced(phrase)) {
      const wanted = String(phrase).split(/\s+/).map(bare).join('');
      for (let at = wanted ? all.indexOf(wanted) : -1; at >= 0; at = all.indexOf(wanted, at + 1)) owner.slice(at, at + wanted.length).forEach((i) => marked.add(i));
      continue;
    }
    const parts = String(phrase).split(/\s+/).map(bare).filter(Boolean);
    for (let i = 0; parts.length && i + parts.length <= keys.length; i++) if (parts.every((p, j) => keys[i + j] === p)) parts.forEach((_, j) => marked.add(i + j));
  }
  const spaced = !hasUnspaced(text);
  return units.map((u, i) => ({word: u.text, highlighted: marked.has(i), space: units[i + 1]?.space ?? spaced}));
};

/** Kinetic type: each word's arrival, spread over the first part of the slot. */
export const wordProgress = (index: number, count: number, t: number, length: number) => {
  const spread = Math.min(length * 0.6, count * 0.22);
  return ease('spring', (t - (count > 1 ? (spread * index) / (count - 1) : 0)) / 0.4);
};

const seedOf = (text: string) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Layered 2D specks that drift up or down. Same id and time, same picture. Positions are fractions of the box. */
export const particles = (id: string, count: number, t: number, direction: 'rise' | 'fall' = 'rise') => {
  const next = random(seedOf(id));
  return Array.from({length: Math.min(200, Math.max(0, Math.round(count)))}, () => {
    const x = next(), y = next(), depth = next(), phase = next() * Math.PI * 2;
    const travel = (y + t * (0.04 + depth * 0.1)) % 1;
    return {x: x + Math.sin(t * (0.5 + depth) + phase) * 0.015, y: direction === 'fall' ? travel : 1 - travel, size: 3 + depth * 10, opacity: 0.2 + depth * 0.6};
  });
};

export const GRADES: Record<string, string> = {
  none: 'none', warm: 'sepia(0.18) saturate(1.18) brightness(1.02)', cool: 'saturate(0.96) hue-rotate(8deg) brightness(1.01)',
  moody: 'contrast(1.16) brightness(0.82) saturate(0.85)', vivid: 'saturate(1.35) contrast(1.06)',
};
