// SVG import by strict allowlist. The file is parsed by a small XML reader that knows no DTD and no custom
// entities, then written out again from the parsed tree, so nothing from the input passes through unexamined.
// Anything that can run, load or expand is refused. Editor metadata is dropped.
import {EngineError} from '../schema.mjs';

export const SVG_LIMITS = {bytes: 512 * 1024, elements: 5000, depth: 32, attributes: 64, value: 2000, data: 200_000, uses: 200, expanded: 20_000, side: 16384, pixels: 80e6};

const list = (text) => new Set(text.split(' '));
const ELEMENTS = list('svg g defs symbol use path rect circle ellipse line polyline polygon text tspan title desc linearGradient radialGradient stop clipPath');
const TEXTUAL = list('text tspan title desc');
const PRESENTATION = list('alignment-baseline clip-path clip-rule color display dominant-baseline fill fill-opacity fill-rule font-family font-size font-style font-variant font-weight letter-spacing opacity paint-order shape-rendering stop-color stop-opacity stroke stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width text-anchor text-decoration text-rendering vector-effect visibility word-spacing');
const GEOMETRY = list('id d points x y x1 y1 x2 y2 cx cy r rx ry fx fy fr dx dy rotate width height viewBox preserveAspectRatio transform gradientTransform gradientUnits spreadMethod offset clipPathUnits pathLength textLength lengthAdjust');
const DROPPED = list('class version baseProfile enable-background');
const NAMED = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};
const ID = /^[A-Za-z_][\w.-]*$/;
const NAME = /^[A-Za-z_][\w.:-]*$/;

const refuse = (why) => { throw new EngineError('BAD_MEDIA', `SVG refused: ${why}`); };
const legal = (n) => n === 9 || n === 10 || n === 13 || (n >= 32 && n <= 0xd7ff) || (n >= 0xe000 && n <= 0xfffd) || (n >= 0x10000 && n <= 0x10ffff);

const decode = (text) => text.replace(/&([^;&]{0,10};)?/g, (all, body) => {
  if (!body) refuse('a stray "&"');
  const name = body.slice(0, -1);
  if (Object.hasOwn(NAMED, name)) return NAMED[name];
  const number = /^#(?:x([0-9a-fA-F]+)|(\d+))$/.exec(name);
  const point = number ? parseInt(number[1] ?? number[2], number[1] ? 16 : 10) : -1;
  if (!legal(point)) refuse('custom or invalid entities are not allowed');
  return String.fromCodePoint(point);
});

/** {name, attributes: [[name, value]], children: [node | string]} for the single root element. */
const parse = (source) => {
  let at = 0, count = 0, root = null;
  const stack = [];
  const match = (pattern) => { pattern.lastIndex = at; const found = pattern.exec(source); if (found) at = pattern.lastIndex; return found; };
  match(/<\?xml\s+version\s*=\s*["']1\.[01]["'](?:\s+encoding\s*=\s*["'](?:utf|UTF)-8["'])?(?:\s+standalone\s*=\s*["'](?:yes|no)["'])?\s*\?>/y);
  while (at < source.length) {
    if (source.startsWith('<!--', at)) {
      const end = source.indexOf('-->', at + 4);
      if (end < 0) refuse('an unclosed comment');
      at = end + 3;
    } else if (source.startsWith('<!', at) || source.startsWith('<?', at)) {
      refuse('DOCTYPE, entity, CDATA and processing instructions are not allowed');
    } else if (source.startsWith('</', at)) {
      const found = match(/<\/([^\s<>/]+)\s*>/y);
      if (!found || stack.pop()?.name !== found[1]) refuse('tags do not match');
    } else if (source[at] === '<') {
      const open = match(/<([^\s<>/="']+)/y);
      if (!open || !NAME.test(open[1])) refuse('not well-formed');
      const node = {name: open[1], attributes: [], children: []};
      const seen = new Set();
      for (let found; (found = match(/\s+([^\s=<>/"']+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y));) {
        const [, name, double, single] = found;
        if (seen.has(name) || seen.size >= SVG_LIMITS.attributes) refuse('repeated or too many attributes');
        seen.add(name);
        node.attributes.push([name, decode(double ?? single)]);
      }
      const end = match(/\s*(\/?)>/y);
      if (!end) refuse('not well-formed');
      if (++count > SVG_LIMITS.elements) refuse('too many elements');
      if (stack.length) stack.at(-1).children.push(node);
      else if (root) refuse('more than one root element');
      else root = node;
      if (!end[1]) stack.push(node);
      if (stack.length > SVG_LIMITS.depth) refuse('nested too deeply');
    } else {
      const next = source.indexOf('<', at);
      const text = source.slice(at, next < 0 ? source.length : next);
      at += text.length;
      if (stack.length) stack.at(-1).children.push(decode(text));
      else if (text.trim()) refuse('text outside the root element');
    }
  }
  if (!root || stack.length) refuse('not a complete document');
  return root;
};

/** A value may not hold anything that could name an outside resource: no ":", "/", "\", "@" or "&". */
const safeValue = (name, value) => {
  if (value.length > (name === 'd' || name === 'points' ? SVG_LIMITS.data : SVG_LIMITS.value)) refuse(`"${name}" is too long`);
  if (/url\s*\(/i.test(value)) {
    if (!/^url\(#[A-Za-z_][\w.-]*\)$/.test(value.trim())) refuse(`"${name}" may only point inside the file`);
  } else if (!/^[\p{L}\p{N}_\s#%.,()+'"-]*$/u.test(value)) refuse(`"${name}" holds characters that are not allowed`);
  return value.trim();
};

const safeStyle = (value) => value.split(';').filter((part) => part.trim()).map((part) => {
  const found = /^\s*([a-z-]+)\s*:([^:]*)$/.exec(part);
  if (!found || !PRESENTATION.has(found[1])) refuse(`style "${part.trim().slice(0, 40)}" is not allowed`);
  return `${found[1]}:${safeValue(found[1], found[2])}`;
}).join(';');

/** A new tree holding only what is allowed, or null for editor data that is dropped whole. */
const clean = (node, isRoot, ids) => {
  if (!isRoot && (node.name === 'metadata' || (node.name.includes(':') && !node.name.startsWith('svg:')))) return null;
  if (!ELEMENTS.has(node.name) || (node.name === 'svg') !== isRoot) refuse(`element "${node.name.slice(0, 40)}" is not allowed`);
  const attributes = new Map();
  for (const [name, value] of node.attributes) {
    if (/^on/i.test(name)) refuse('event handlers are not allowed');
    if (name === 'href' || name === 'xlink:href') {
      if (!/^#[A-Za-z_][\w.-]*$/.test(value)) refuse('links may only point inside the file');
      if (!['use', 'linearGradient', 'radialGradient'].includes(node.name)) refuse(`"${node.name}" may not link`);
      attributes.set('href', value);
    } else if (name === 'xml:space') {
      if (value === 'preserve') attributes.set(name, value);
    } else if (name === 'xmlns' || name.includes(':') || name.startsWith('data-') || DROPPED.has(name)) {
      continue;
    } else if (name === 'style') {
      attributes.set(name, safeStyle(value));
    } else if (PRESENTATION.has(name) || GEOMETRY.has(name)) {
      if (name === 'id' && (!ID.test(value) || ids.has(value))) refuse('ids must be simple and unique');
      attributes.set(name, safeValue(name, value));
    } else refuse(`attribute "${name.slice(0, 40)}" is not allowed`);
  }
  const children = [];
  const out = {name: node.name, attributes, children};
  if (attributes.has('id')) ids.set(attributes.get('id'), out);
  for (const child of node.children) {
    if (typeof child === 'string') {
      if (TEXTUAL.has(node.name)) children.push(child);
      else if (child.trim()) refuse(`text is not expected in "${node.name}"`);
    } else {
      const kept = clean(child, false, ids);
      if (kept) children.push(kept);
    }
  }
  return out;
};

// <use> is the one way a small file can draw a huge amount: a target may not hold another <use>, and the
// total drawn through them is bounded.
const boundUses = (root, ids) => {
  const measure = (node) => node.children.reduce((sum, child) => {
    if (typeof child === 'string') return sum;
    const inner = measure(child);
    return {size: sum.size + inner.size, uses: sum.uses + inner.uses};
  }, {size: 1, uses: node.name === 'use' ? 1 : 0});
  let uses = 0, expanded = 0;
  const walk = (node) => {
    if (node.name === 'use') {
      const target = ids.get(node.attributes.get('href')?.slice(1));
      if (!target) refuse('"use" must point to an element in the file');
      const {size, uses: inner} = measure(target);
      if (inner) refuse('"use" of another "use" is not allowed');
      uses += 1;
      expanded += size;
      if (uses > SVG_LIMITS.uses || expanded > SVG_LIMITS.expanded) refuse('it expands too far');
    }
    for (const child of node.children) if (typeof child !== 'string') walk(child);
  };
  walk(root);
};

const sizeOf = (root) => {
  const length = (name) => { const found = /^(\d+(?:\.\d+)?)(?:px)?$/.exec(root.attributes.get(name) ?? ''); return found ? Number(found[1]) : undefined; };
  const box = (root.attributes.get('viewBox') ?? '').split(/[\s,]+/).map(Number);
  const width = Math.round(length('width') ?? box[2]), height = Math.round(length('height') ?? box[3]);
  if (!(width > 0 && height > 0)) refuse('it needs a width and height, or a viewBox');
  if (width > SVG_LIMITS.side || height > SVG_LIMITS.side || width * height > SVG_LIMITS.pixels) refuse(`${width}x${height} is too large`);
  return {width, height};
};

const escape = (text) => text.replace(/[&<>"\r]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\r': '&#13;'})[c]);
const write = (node) => {
  const attributes = [...node.attributes].map(([name, value]) => ` ${name}="${escape(value)}"`).join('');
  const inner = node.children.map((c) => (typeof c === 'string' ? escape(c) : write(c))).join('');
  return `<${node.name}${node.name === 'svg' ? ' xmlns="http://www.w3.org/2000/svg"' : ''}${attributes}${inner ? `>${inner}</${node.name}>` : '/>'}`;
};

/** {data, width, height}: the cleaned file, or a BAD_MEDIA refusal. Cleaning the result again changes nothing. */
export const sanitizeSvg = (input) => {
  const bytes = Buffer.from(input);
  if (!bytes.length || bytes.length > SVG_LIMITS.bytes) refuse(`it must be between 1 byte and ${SVG_LIMITS.bytes / 1024} KB`);
  let text;
  try { text = new TextDecoder('utf-8', {fatal: true}).decode(bytes); } catch { refuse('it is not UTF-8 text'); }
  if ([...text].some((c) => !legal(c.codePointAt(0)))) refuse('it holds control characters');
  const ids = new Map();
  const root = clean(parse(text.replace(/\r\n?/g, '\n')), true, ids);
  boundUses(root, ids);
  const {width, height} = sizeOf(root);
  root.attributes.set('width', String(width));
  root.attributes.set('height', String(height));
  const data = Buffer.from(write(root));
  if (data.length > SVG_LIMITS.bytes) refuse('the cleaned file is too large');
  return {data, width, height};
};
