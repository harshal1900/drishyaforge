// An independent arrangement for each shape, from what a scene holds: not the same boxes squeezed or cropped. A wide
// frame puts a contained picture beside its words; a tall one puts them above and below; words over a full-frame
// picture go where its recorded subject is not. The result is boxes in layer.formats[shape], for a person to review.
import {canvasSize} from './output.mjs';
import {EngineError, FORMATS} from './schema.mjs';
import {source} from './ts.mjs';
import {trackAt} from './framing.mjs';

const round = (n) => Math.round(n * 10000) / 10000;
const rounded = (b) => ({x: round(b.x), y: round(b.y), w: round(b.w), h: round(b.h)});
// Height a block of each kind asks for, as a share of the content area.
const TALL = {title: 0.3, kinetic: 0.4, text: 0.22, callout: 0.16, lowerThird: 0.15, cta: 0.12, diagram: 0.55};
const GAP = 0.03;

/** Blocks one under another inside `area`, at their asked heights or shrunk together, placed by `at` (0 top, 1 foot). */
const stack = (blocks, area, at) => {
  const asked = blocks.map((l) => TALL[l.type] * area.h);
  const gap = GAP * area.h;
  const fit = Math.min(1, (area.h - gap * (blocks.length - 1)) / asked.reduce((a, b) => a + b, 0));
  const total = asked.reduce((a, b) => a + b * fit, 0) + gap * (blocks.length - 1);
  let y = area.y + (area.h - total) * at;
  return blocks.map((layer, i) => {
    const box = {x: area.x, y, w: area.w, h: asked[i] * fit};
    y += box.h + gap;
    return {layer, box};
  });
};

const shared = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** Where the recorded subjects of a full-frame picture sit in this shape, as fractions of the frame. */
const subjectsOf = (backgrounds, doc, format, size, mediaGeometry, reframe) => backgrounds.flatMap((layer) => {
  const asset = doc.assets.find((a) => a.id === layer.assetId);
  if (!layer.subjects?.length || !asset?.width || !asset?.height) return [];
  const view = reframe(layer, format);
  return layer.subjects.map((s) => {
    const focus = (!layer.formats?.[format]?.focus && trackAt(layer.focusTrack, s.t)) || view.focus;
    const g = mediaGeometry(asset, {x: 0, y: 0, w: size.width, h: size.height}, {crop: view.crop, focus});
    return {x: (g.shown.x + g.media.x + s.x * g.media.w) / size.width, y: (g.shown.y + g.media.y + s.y * g.media.h) / size.height, w: (s.w * g.media.w) / size.width, h: (s.h * g.media.h) / size.height};
  });
});

/** The boxes of one scene in one shape: [{layer, box}]. */
const arrange = (scene, doc, format, lib) => {
  const {contentArea, captionScale, isKeyGraphic, mediaGeometry, reframe} = lib;
  const size = canvasSize(format, doc);
  const captions = doc.brief.captions?.enabled !== false && captionScale(doc.brief.captions?.size);
  const area = contentArea(format, size, captions, doc.brief.captions?.position);
  const layers = scene.layers ?? [];
  const words = layers.filter((l) => TALL[l.type]);
  const shown = layers.filter((l) => (l.type === 'video' || l.type === 'image') && isKeyGraphic(l));
  const behind = layers.filter((l) => (l.type === 'video' || l.type === 'image') && !isKeyGraphic(l));
  const wide = size.width > size.height;
  if (shown.length) {
    // The picture and the words each get their own part of the frame.
    const row = (list, box, across) => list.map((layer, i) => ({layer, box: across
      ? {x: box.x + (i * (box.w + GAP)) / list.length, y: box.y, w: (box.w - GAP * (list.length - 1)) / list.length, h: box.h}
      : {x: box.x, y: box.y + (i * (box.h + GAP)) / list.length, w: box.w, h: (box.h - GAP * (list.length - 1)) / list.length}}));
    if (!words.length) return row(shown, area, wide);
    if (wide) {
      const media = {...area, w: area.w * 0.58};
      return [...row(shown, media, false), ...stack(words, {...area, x: area.x + media.w + GAP, w: area.w - media.w - GAP}, 0.5)];
    }
    const head = {...area, h: area.h * 0.34};
    return [...stack(words, head, 0), ...row(shown, {...area, y: area.y + head.h + GAP, h: area.h - head.h - GAP}, false)];
  }
  if (!words.length) return [];
  const subjects = subjectsOf(behind, doc, format, size, mediaGeometry, reframe);
  if (!subjects.length) return stack(words, wide ? {...area, x: area.x + area.w * 0.1, w: area.w * 0.8} : area, behind.length ? 1 : 0.5);
  // Candidate places; the one that hides least of the subject wins, the first of equals.
  const column = (x, w, at) => stack(words, {...area, x: area.x + area.w * x, w: area.w * w}, at);
  const band = (at) => stack(words, {...area, y: area.y + area.h * at * 0.58, h: area.h * 0.42}, at);
  const choices = [...(wide ? [column(0, 0.4, 0.5), column(0.6, 0.4, 0.5)] : []), band(1), band(0), ...(wide ? [] : [stack(words, area, 0.5)])];
  const hidden = (placed) => placed.reduce((sum, {box}) => sum + subjects.reduce((n, s) => n + shared(box, s) / (s.w * s.h || 1), 0), 0) / subjects.length;
  return choices.reduce((best, c) => (hidden(c) < hidden(best) - 1e-6 ? c : best));
};

/**
 * `{ops, kept, problems}` for the asked shapes (by default the project's). A box set by hand for a shape is kept
 * unless `replace`. `problems` are what the layout check still finds afterwards.
 */
export const composeShapes = async (doc, {formats = doc.brief.formats, sceneId, replace = false, measure} = {}) => {
  if (!Array.isArray(formats) || !formats.length || !formats.every((f) => FORMATS.includes(f))) throw new EngineError('BAD_REQUEST', `choose formats from: ${FORMATS.join(', ')}`);
  const scenes = doc.timeline.scenes.filter((s) => sceneId === undefined || s.id === sceneId);
  if (!scenes.length) throw new EngineError('NOT_FOUND', 'no such scene');
  const lib = await source('timeline/layout.ts');
  const next = structuredClone(doc);
  const changed = new Map();
  let kept = 0;
  for (const scene of scenes) for (const format of formats) {
    for (const {layer, box} of arrange(scene, doc, format, lib)) {
      if (!replace && layer.formats?.[format]?.box) { kept++; continue; }
      const target = next.timeline.scenes.find((s) => s.id === scene.id).layers.find((l) => l.id === layer.id);
      target.formats = {...target.formats, [format]: {...target.formats?.[format], box: rounded(box)}};
      changed.set(`${scene.id}\n${layer.id}`, {op: 'updateLayer', sceneId: scene.id, layerId: layer.id, changes: {formats: target.formats}});
    }
  }
  if (!changed.size) throw new EngineError('NOTHING_TO_DO', kept ? 'every layer already has a box set for these shapes; pass replace to lay them out again' : 'no layer here is words or a contained picture to arrange');
  const {layoutProblems} = await source('timeline/boxes.ts');
  const problems = formats.flatMap((format) => layoutProblems(next, {format, size: canvasSize(format, doc), measure}).filter((p) => sceneId === undefined || p.sceneId === sceneId).map((p) => ({...p, format})));
  return {ops: [...changed.values()], kept, problems};
};
