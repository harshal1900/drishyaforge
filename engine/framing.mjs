// Reading the analysis tracks a layer keeps (source seconds): the subject focus and the stabilising shifts. Planning
// them is in framing-plan.mjs. No imports, so the composition and Node share it.

/** `keys` [{t, ...}] read at `t`, moving in straight lines between keys and holding at the ends. */
export const trackAt = (keys, t) => {
  if (!keys?.length) return undefined;
  const next = keys.findIndex((k) => k.t > t);
  if (next === 0) return keys[0];
  if (next < 0) return keys.at(-1);
  const a = keys[next - 1], b = keys[next], p = (t - a.t) / (b.t - a.t);
  return Object.fromEntries(Object.keys(a).map((key) => [key, a[key] + (b[key] - a[key]) * p]));
};

/**
 * The transform of a stabilised picture at source second `t`. `g` is mediaGeometry(): the media is shifted and, only as
 * far as needed for no edge to show inside the frame anywhere in the track, scaled about the middle of the frame.
 */
export const stabiliseTransform = (keys, t, g) => {
  const at = trackAt(keys, t);
  const axis = (name, offset, media, shown) => {
    const before = -offset, after = media + offset - shown;
    const most = Math.max(0, ...keys.map((k) => k[name])), least = Math.max(0, ...keys.map((k) => -k[name]));
    return Math.max(1, (most * media + shown / 2) / (before + shown / 2), (least * media + shown / 2) / (after + shown / 2));
  };
  const scale = Math.max(axis('x', g.media.x, g.media.w, g.shown.w), axis('y', g.media.y, g.media.h, g.shown.h));
  return {x: at.x * g.media.w, y: at.y * g.media.h, scale, origin: {x: g.shown.w / 2 - g.media.x, y: g.shown.h / 2 - g.media.y}};
};
