// Puts rigs, props and sets into a frame: the geometry between a scene and its renderer, kept pure so it is tested.
import {checkShapes, resolveActor} from './rig.mjs';

const HEX = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const GROUPS = ['background', 'props', 'foreground'];
/** How strongly each group follows the camera. */
export const DEPTHS = {background: 0.5, props: 1, foreground: 1.3};
export const BLENDS = ['multiply', 'screen', 'soft-light'];

/** Problems with a set: {id, background, props, foreground: [items], lighting: [washes]}. */
export const setProblems = (set, path = 'set') => {
  const problems = [];
  const need = (ok, p, message) => { if (!ok) problems.push({path: p, message}); return !!ok; };
  const c = {
    need, object: (v, p, keys) => need(isObject(v), p, 'must be an object') && Object.keys(v).every((k) => need(keys.includes(k), `${p}.${k}`, 'is not a set field')),
    num: (v, p, lo = -10000, hi = 10000) => need(Number.isFinite(v) && v >= lo && v <= hi, p, `must be a number from ${lo} to ${hi}`),
    optNum: (v, p, lo, hi) => v === undefined || c.num(v, p, lo, hi),
    list: (v, p, max) => (need(Array.isArray(v) && v.length <= max, p, `must be a list of at most ${max}`) ? v : []),
  };
  const pair = (v, p, keys, lo, hi) => { if (v !== undefined && c.object(v, p, keys)) for (const k of keys) c.num(v[k], `${p}.${k}`, lo, hi); };
  for (const group of GROUPS) {
    for (const [i, item] of c.list(set?.[group] ?? [], `${path}.${group}`, 100).entries()) {
      const at = `${path}.${group}.${i}`;
      if (!c.object(item, at, ['id', 'depth', 'color', 'assetId', 'at', 'size', 'view', 'shapes'])) continue;
      if (item.id !== undefined) need(ID.test(item.id), `${at}.id`, 'needs a plain identifier');
      if (item.assetId !== undefined) need(ID.test(item.assetId), `${at}.assetId`, 'needs an imported image asset id');
      if (item.color !== undefined) need(typeof item.color === 'string' && HEX.test(item.color), `${at}.color`, 'must be a hex colour');
      c.optNum(item.depth, `${at}.depth`, 0, 2);
      pair(item.at, `${at}.at`, ['x', 'y'], -2, 3);
      pair(item.size, `${at}.size`, ['w', 'h'], 0, 3);
      pair(item.view, `${at}.view`, ['width', 'height'], 1, 10000);
      if (item.shapes !== undefined) checkShapes(c, item.shapes, `${at}.shapes`, {});
    }
  }
  for (const [i, light] of c.list(set?.lighting ?? [], `${path}.lighting`, 8).entries()) {
    const at = `${path}.lighting.${i}`;
    if (!c.object(light, at, ['color', 'opacity', 'blend'])) continue;
    need(typeof light.color === 'string' && HEX.test(light.color), `${at}.color`, 'must be a hex colour');
    c.optNum(light.opacity, `${at}.opacity`, 0, 1);
    if (light.blend !== undefined) need(BLENDS.includes(light.blend), `${at}.blend`, `must be one of ${BLENDS.join(', ')}`);
  }
  return problems;
};

/** Every set problem in a document, including a scene naming a set that is not there. */
export const sceneryProblems = (doc) => [
  ...(doc.sets ?? []).flatMap((set, i) => setProblems(set, `sets.${i}`)),
  ...(doc.timeline?.scenes ?? []).flatMap((scene, i) => (!scene.setId || (doc.sets ?? []).some((s) => s.id === scene.setId) ? [] : [{path: `timeline.scenes.${i}.setId`, message: `unknown set "${scene.setId}"`}])),
];

/** The set a scene plays in. A named set that is missing or unsafe stops the render: there is no stand-in picture. */
export const setFor = (doc, scene) => {
  if (!scene.setId) return undefined;
  const set = (doc.sets ?? []).find((s) => s.id === scene.setId);
  if (!set) throw new Error(`Scene "${scene.id}" needs set "${scene.setId}", which the project does not have`);
  const problem = setProblems(set)[0];
  if (problem) throw new Error(`Set "${set.id}" is invalid: ${problem.path} ${problem.message}`);
  return set;
};

/** Image assets a scene needs for its set and its characters' sprite atlases. */
export const stageAssets = (doc, scene) => {
  const set = (doc.sets ?? []).find((s) => s.id === scene.setId);
  const ids = GROUPS.flatMap((g) => (set?.[g] ?? []).map((item) => item.assetId));
  for (const layer of scene.layers ?? []) {
    if (layer.type !== 'character') continue;
    const who = resolveActor(doc, layer.actorId ?? layer.character);
    if (who.kind === 'rig') ids.push(...(who.rig.atlases ?? []).map((a) => a.assetId));
  }
  return ids.filter(Boolean);
};

/** Where a rig's own coordinates land for a layer box in pixels: it keeps its shape and stands on the box's floor. */
export const placement = (rect, size) => {
  const scale = Math.min(rect.w / size.width, rect.h / size.height);
  return {scale, x: rect.x + (rect.w - size.width * scale) / 2, y: rect.y + rect.h - size.height * scale};
};
export const toRigSpace = (point, rect, size) => {
  const p = placement(rect, size);
  return {x: (point.x - p.x) / p.scale, y: (point.y - p.y) / p.scale};
};
