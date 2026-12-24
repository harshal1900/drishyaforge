// Data-only 2D character rigs: the format, its validator and cast resolution. A rig is plain JSON made of shapes and
// atlas sprites: no code, markup, URLs or file paths, so a rig from anywhere is safe to draw once it passes here.

export const RIG_VERSION = 1;
export const RIG_STYLES = Object.freeze(['adult', 'child', 'creature']);
/** Parts with a role are moved by the pose runtime. Parts without one ride along with their parent. */
export const RIG_ROLES = Object.freeze(['root', 'torso', 'head', 'upperArmL', 'lowerArmL', 'handL', 'upperArmR', 'lowerArmR', 'handR',
  'upperLegL', 'lowerLegL', 'footL', 'upperLegR', 'lowerLegR', 'footR', 'eyeL', 'eyeR', 'browL', 'browR', 'mouth']);
export const SHAPE_KINDS = Object.freeze(['rect', 'ellipse', 'path']);
/** Characters drawn in code that ship as examples. */
export const EXAMPLE_CHARACTERS = Object.freeze(['pip', 'moss']);
export const RIG_LIMITS = Object.freeze({parts: 80, shapes: 24, path: 2000, atlases: 4, sprites: 256, side: 8192, coordinate: 10000, palette: 32, variants: 32});

const ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const HEX = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9eE\s,.+-]*$/;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

const checker = (problems) => {
  const need = (ok, path, message) => { if (!ok) problems.push({path, message}); return !!ok; };
  /** Objects may hold only the listed keys, so nothing unexpected rides along. */
  const object = (v, path, keys) => need(isObject(v), path, 'must be an object') &&
    Object.keys(v).every((k) => need(keys.includes(k), `${path}.${k}`, 'is not a rig field'));
  const num = (v, path, min = -RIG_LIMITS.coordinate, max = RIG_LIMITS.coordinate) =>
    need(Number.isFinite(v) && v >= min && v <= max, path, `must be a number from ${min} to ${max}`);
  const optNum = (v, path, min, max) => v === undefined || num(v, path, min, max);
  const list = (v, path, max) => (need(Array.isArray(v) && v.length <= max, path, `must be a list of at most ${max}`) ? v : []);
  const entries = (v, path, max) => {
    if (v === undefined || !need(isObject(v) && Object.keys(v).length <= max, path, `must be an object of at most ${max} entries`)) return [];
    return Object.entries(v).filter(([k]) => need(ID.test(k), `${path}.${k}`, 'needs a plain name'));
  };
  return {need, object, num, optNum, list, entries};
};

/** Colours are hex, `none`, or `$name` from the rig's palette: never `url(...)` or anything that loads a resource. */
const paint = (c, v, path, palette) => v === undefined || c.need(typeof v === 'string' && (v === 'none' || HEX.test(v) ||
  (v.startsWith('$') && own(palette, v.slice(1)))), path, 'must be a hex colour, "none" or a $palette name');

export const checkShapes = (c, shapes, path, palette) => {
  for (const [i, s] of c.list(shapes, path, RIG_LIMITS.shapes).entries()) {
    const at = `${path}.${i}`;
    if (!c.object(s, at, ['kind', 'x', 'y', 'w', 'h', 'r', 'd', 'fill', 'stroke', 'strokeWidth', 'opacity'])) continue;
    if (!c.need(SHAPE_KINDS.includes(s.kind), `${at}.kind`, `must be one of ${SHAPE_KINDS.join(', ')}`)) continue;
    if (s.kind === 'path') c.need(typeof s.d === 'string' && s.d.length <= RIG_LIMITS.path && PATH.test(s.d), `${at}.d`, 'must be SVG path commands and numbers only');
    else {
      c.num(s.x, `${at}.x`); c.num(s.y, `${at}.y`); c.num(s.w, `${at}.w`, 0); c.num(s.h, `${at}.h`, 0);
      c.optNum(s.r, `${at}.r`, 0, RIG_LIMITS.coordinate);
    }
    paint(c, s.fill, `${at}.fill`, palette); paint(c, s.stroke, `${at}.stroke`, palette);
    c.optNum(s.strokeWidth, `${at}.strokeWidth`, 0, 200); c.optNum(s.opacity, `${at}.opacity`, 0, 1);
  }
};

const checkPalette = (c, value, path, palette) => {
  for (const [k, v] of c.entries(value, path, RIG_LIMITS.palette)) {
    c.need(typeof v === 'string' && HEX.test(v), `${path}.${k}`, 'must be a hex colour');
    if (palette) c.need(own(palette, k), `${path}.${k}`, 'is not in the rig palette');
  }
};

const structured = (outfit) => isObject(outfit?.palette) || isObject(outfit?.parts);

/**
 * The rig and colours of one outfit. Only the drawing changes: parts keep their ids, places and joints, so
 * poses, anchors and movement are the same in every outfit.
 */
const dressed = (rig, name) => {
  const outfit = name ? rig.wardrobe[name] : undefined;
  if (!outfit) return {rig, colors: {}};
  if (!structured(outfit)) return {rig, colors: outfit};
  const parts = outfit.parts ? rig.parts.map((part) => {
    const change = own(outfit.parts, part.id) ? outfit.parts[part.id] : undefined;
    if (!change) return part;
    const {shapes, sprite, ...kept} = part;
    if (change.hidden) return kept;
    return {...kept, ...(change.shapes ? {shapes: change.shapes} : {}), ...(change.sprite ? {sprite: change.sprite} : {})};
  }) : rig.parts;
  return {rig: {...rig, parts}, colors: outfit.palette ?? {}};
};

/** The outfit a cast member wears in a scene: the scene's own choice, else the first of the member's wardrobe. */
export const outfitIn = (doc, scene, castId) => {
  const chosen = isObject(scene?.wardrobe) && own(scene.wardrobe, castId) ? scene.wardrobe[castId] : (doc.cast ?? []).find((m) => m.id === castId)?.wardrobe?.[0];
  return typeof chosen === 'string' && chosen ? chosen : undefined;
};

/** Problems with one rig, as {path, message}. An empty list means it is safe to draw. */
export const validateRig = (rig, path = 'rig') => {
  const problems = [];
  const c = checker(problems);
  if (!c.object(rig, path, ['rigVersion', 'id', 'name', 'style', 'size', 'palette', 'atlases', 'parts', 'anchors', 'mouths', 'eyes', 'expressions', 'wardrobe', 'sitDrop', 'license', 'rights'])) return problems;
  if (rig.rights !== undefined) c.need(isObject(rig.rights), `${path}.rights`, 'must be a rights record');
  c.need(rig.rigVersion === RIG_VERSION, `${path}.rigVersion`, `must be ${RIG_VERSION}`);
  c.need(ID.test(rig.id ?? ''), `${path}.id`, 'needs a plain identifier');
  for (const key of ['name', 'license']) if (rig[key] !== undefined) c.need(typeof rig[key] === 'string' && rig[key].length <= 500, `${path}.${key}`, 'must be short text');
  if (rig.style !== undefined) c.need(RIG_STYLES.includes(rig.style), `${path}.style`, `must be one of ${RIG_STYLES.join(', ')}`);
  if (c.object(rig.size, `${path}.size`, ['width', 'height'])) {
    c.num(rig.size.width, `${path}.size.width`, 1, RIG_LIMITS.side); c.num(rig.size.height, `${path}.size.height`, 1, RIG_LIMITS.side);
  }
  c.optNum(rig.sitDrop, `${path}.sitDrop`, 0, RIG_LIMITS.side);
  checkPalette(c, rig.palette, `${path}.palette`);
  const palette = isObject(rig.palette) ? rig.palette : {};

  const atlases = new Map();
  for (const [i, a] of c.list(rig.atlases ?? [], `${path}.atlases`, RIG_LIMITS.atlases).entries()) {
    const at = `${path}.atlases.${i}`;
    if (!c.object(a, at, ['id', 'assetId', 'width', 'height', 'sprites'])) continue;
    c.need(ID.test(a.id ?? '') && !atlases.has(a.id), `${at}.id`, 'needs a unique id');
    // An atlas is an imported image asset of the project, never a path or an address.
    c.need(ID.test(a.assetId ?? ''), `${at}.assetId`, 'needs the id of an imported image asset');
    c.num(a.width, `${at}.width`, 1, RIG_LIMITS.side); c.num(a.height, `${at}.height`, 1, RIG_LIMITS.side);
    for (const [name, s] of c.entries(a.sprites, `${at}.sprites`, RIG_LIMITS.sprites)) {
      const sp = `${at}.sprites.${name}`;
      if (!c.object(s, sp, ['x', 'y', 'w', 'h'])) continue;
      c.num(s.x, `${sp}.x`, 0); c.num(s.y, `${sp}.y`, 0); c.num(s.w, `${sp}.w`, 1); c.num(s.h, `${sp}.h`, 1);
      c.need(s.x + s.w <= a.width && s.y + s.h <= a.height, sp, 'reaches outside its atlas');
    }
    atlases.set(a.id, a);
  }
  /** Something drawable: shapes, or one atlas sprite placed by the point of it that sits on the pivot. */
  const drawable = (d, at) => {
    if (d.shapes !== undefined) checkShapes(c, d.shapes, `${at}.shapes`, palette);
    if (d.sprite !== undefined && c.object(d.sprite, `${at}.sprite`, ['atlas', 'name', 'anchor', 'scale'])) {
      const atlas = atlases.get(d.sprite.atlas);
      c.need(atlas && isObject(atlas.sprites) && own(atlas.sprites, d.sprite.name), `${at}.sprite`, 'names a sprite no atlas has');
      if (d.sprite.anchor !== undefined && c.object(d.sprite.anchor, `${at}.sprite.anchor`, ['x', 'y'])) {
        c.num(d.sprite.anchor.x, `${at}.sprite.anchor.x`); c.num(d.sprite.anchor.y, `${at}.sprite.anchor.y`);
      }
      c.optNum(d.sprite.scale, `${at}.sprite.scale`, 0.01, 100);
    }
  };

  const parts = new Map();
  const roles = new Set();
  for (const [i, p] of c.list(rig.parts, `${path}.parts`, RIG_LIMITS.parts).entries()) {
    const at = `${path}.parts.${i}`;
    if (!c.object(p, at, ['id', 'parent', 'role', 'at', 'rotation', 'z', 'limits', 'shapes', 'sprite'])) continue;
    c.need(ID.test(p.id ?? '') && !parts.has(p.id), `${at}.id`, 'needs a unique id');
    if (p.role !== undefined) { c.need(RIG_ROLES.includes(p.role) && !roles.has(p.role), `${at}.role`, 'must be a known role used once'); roles.add(p.role); }
    if (p.at !== undefined && c.object(p.at, `${at}.at`, ['x', 'y'])) { c.num(p.at.x, `${at}.at.x`); c.num(p.at.y, `${at}.at.y`); }
    c.optNum(p.rotation, `${at}.rotation`, -360, 360); c.optNum(p.z, `${at}.z`, -1000, 1000);
    if (p.limits !== undefined) c.need(Array.isArray(p.limits) && p.limits.length === 2 && p.limits.every(Number.isFinite) && p.limits[0] <= p.limits[1], `${at}.limits`, 'must be [min, max] degrees');
    drawable(p, at);
    // Parents come first, which also rules out cycles.
    c.need(p.parent === undefined || parts.has(p.parent), `${at}.parent`, 'must name an earlier part');
    parts.set(p.id, p);
  }
  c.need(parts.size > 0, `${path}.parts`, 'needs at least one part');

  for (const [name, a] of c.entries(rig.anchors, `${path}.anchors`, RIG_LIMITS.parts)) {
    const at = `${path}.anchors.${name}`;
    if (!c.object(a, at, ['part', 'x', 'y'])) continue;
    c.need(parts.has(a.part), `${at}.part`, 'names an unknown part');
    c.num(a.x, `${at}.x`); c.num(a.y, `${at}.y`);
  }
  // Swappable pictures for the mouth (by viseme) and the eyes (open, closed, or any expression name).
  for (const key of ['mouths', 'eyes']) {
    for (const [name, d] of c.entries(rig[key], `${path}.${key}`, RIG_LIMITS.variants)) {
      if (c.object(d, `${path}.${key}.${name}`, ['shapes', 'sprite'])) drawable(d, `${path}.${key}.${name}`);
    }
  }
  for (const [name, e] of c.entries(rig.expressions, `${path}.expressions`, RIG_LIMITS.variants)) {
    const at = `${path}.expressions.${name}`;
    if (!c.object(e, at, ['browL', 'browR', 'browLift', 'headTilt', 'eyes', 'mouth'])) continue;
    for (const key of ['browL', 'browR', 'headTilt']) c.optNum(e[key], `${at}.${key}`, -90, 90);
    c.optNum(e.browLift, `${at}.browLift`);
    if (e.eyes !== undefined) c.need(isObject(rig.eyes) && own(rig.eyes, e.eyes), `${at}.eyes`, 'names unknown eyes');
    if (e.mouth !== undefined) c.need(isObject(rig.mouths) && own(rig.mouths, e.mouth), `${at}.mouth`, 'names an unknown mouth');
  }
  // An outfit is either colours from the palette, or {palette?, parts?} which also redraws or hides parts.
  for (const [name, w] of c.entries(rig.wardrobe, `${path}.wardrobe`, RIG_LIMITS.variants)) {
    const at = `${path}.wardrobe.${name}`;
    if (!structured(w)) { checkPalette(c, w, at, palette); continue; }
    if (!c.object(w, at, ['palette', 'parts'])) continue;
    checkPalette(c, w.palette, `${at}.palette`, palette);
    for (const [id, change] of c.entries(w.parts, `${at}.parts`, RIG_LIMITS.parts)) {
      const where = `${at}.parts.${id}`;
      c.need(parts.has(id), where, 'names an unknown part');
      if (!c.object(change, where, ['shapes', 'sprite', 'hidden'])) continue;
      c.need(change.hidden === undefined || typeof change.hidden === 'boolean', `${where}.hidden`, 'must be true or false');
      drawable(change, where);
    }
  }
  return problems;
};

/**
 * Who a character reference means in this project. Returns {kind: 'example', id} or {kind: 'rig', rig, palette},
 * and throws for anything unknown: one character is never drawn in place of another.
 * Rigs are project data in `doc.characters`; a cast entry points at one with `rig`.
 */
export const resolveActor = (doc, ref, scene) => {
  const cast = doc.cast ?? [];
  const rigs = doc.characters ?? [];
  // Older projects have neither a cast nor a character on the layer; those were always Pip.
  const id = ref ?? (cast.length ? undefined : 'pip');
  if (!id) throw new Error('A character layer needs actorId naming a cast member');
  const entry = cast.find((m) => m.id === id);
  const key = entry ? entry.rig ?? entry.id : id;
  const rig = rigs.find((r) => r?.id === key);
  if (rig) {
    const problems = validateRig(rig);
    if (problems.length) throw new Error(`Rig "${key}" is invalid: ${problems[0].path} ${problems[0].message}`);
    const wardrobe = outfitIn(doc, scene, id);
    if (wardrobe && !own(rig.wardrobe ?? {}, wardrobe)) throw new Error(`Rig "${key}" has no wardrobe "${wardrobe}"`);
    const overrides = isObject(entry?.palette) ? Object.fromEntries(Object.entries(entry.palette).filter(([k, v]) => own(rig.palette ?? {}, k) && HEX.test(v))) : {};
    const worn = dressed(rig, wardrobe);
    return {kind: 'rig', id, rig: worn.rig, palette: {...rig.palette, ...worn.colors, ...overrides}, ...(wardrobe ? {outfit: wardrobe} : {})};
  }
  if (EXAMPLE_CHARACTERS.includes(key)) {
    if (isObject(scene?.wardrobe) && own(scene.wardrobe, id)) throw new Error(`"${id}" is an example figure with one outfit; give the character a rig with a wardrobe to change clothes`);
    return {kind: 'example', id: key};
  }
  if (entry) throw new Error(`Cast member "${id}" has no rig "${key}"; add it to characters or set cast rig to one that exists`);
  throw new Error(`Unknown character "${id}"; add it to cast with a rig (examples: ${EXAMPLE_CHARACTERS.join(', ')})`);
};

/** What each action needs besides `actorId`: any one name of a group, from every group. */
const NEEDS = {
  enter: [], exit: [], walk: [], sit: [], stand: [], gesture: [], headTurn: [], eyeDirection: [], release: [], expression: [['expression']],
  reach: [['target', 'targetId', 'propId']], point: [['target', 'targetId', 'propId']], touch: [['target', 'targetId', 'propId']],
  look: [['target', 'targetId', 'propId']], type: [['propId']], hold: [['propId']], place: [['propId']], anchor: [['propId']],
  give: [['propId'], ['targetId']],
};
export const ACTION_TYPES = Object.freeze(Object.keys(NEEDS));

/** Every rig and character-reference problem in a document, for project validation. */
export const castProblems = (doc) => {
  const problems = [];
  const seen = new Set();
  for (const [i, rig] of (doc.characters ?? []).entries()) {
    problems.push(...validateRig(rig, `characters.${i}`));
    if (seen.has(rig?.id)) problems.push({path: `characters.${i}.id`, message: 'needs a unique rig id'});
    seen.add(rig?.id);
    for (const atlas of Array.isArray(rig?.atlases) ? rig.atlases : []) {
      if (!(doc.assets ?? []).some((a) => a.id === atlas?.assetId && a.kind === 'image')) problems.push({path: `characters.${i}.atlases`, message: `needs an imported image asset "${atlas?.assetId}"`});
    }
  }
  const check = (ref, path, scene) => { try { resolveActor(doc, ref, scene); } catch (error) { problems.push({path, message: error.message}); } };
  // A voice-only member, such as a narrator, needs no rig until a character layer draws them.
  for (const [i, member] of (doc.cast ?? []).entries()) if (member?.rig !== undefined) check(member.id, `cast.${i}`);
  for (const [i, scene] of (doc.timeline?.scenes ?? []).entries()) {
    for (const [j, action] of (scene?.actions ?? []).entries()) {
      const path = `timeline.scenes.${i}.actions.${j}`;
      if (!own(NEEDS, action?.type ?? '')) { problems.push({path: `${path}.type`, message: `unknown action "${action?.type}"; use one of ${ACTION_TYPES.join(', ')}`}); continue; }
      for (const group of [['actorId'], ...NEEDS[action.type]]) {
        if (!group.some((key) => action[key])) problems.push({path, message: `"${action.type}" needs ${group.join(' or ')}`});
      }
    }
    for (const [j, layer] of (scene?.layers ?? []).entries()) {
      if (layer?.type === 'character') check(layer.actorId ?? layer.character, `timeline.scenes.${i}.layers.${j}`, scene);
    }
    if (scene?.wardrobe === undefined) continue;
    const at = `timeline.scenes.${i}.wardrobe`;
    if (!isObject(scene.wardrobe)) { problems.push({path: at, message: 'maps cast ids to outfit names'}); continue; }
    for (const [castId, name] of Object.entries(scene.wardrobe)) {
      const member = (doc.cast ?? []).find((m) => m.id === castId);
      const rig = member && (doc.characters ?? []).find((r) => r?.id === (member.rig ?? member.id));
      if (!member) problems.push({path: `${at}.${castId}`, message: 'is not in the cast'});
      else if (typeof name !== 'string' || !rig || !own(rig.wardrobe ?? {}, name)) problems.push({path: `${at}.${castId}`, message: `no rig of "${castId}" has an outfit "${name}"`});
    }
  }
  return problems;
};
