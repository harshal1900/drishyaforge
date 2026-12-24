// Presentation intake. A document is untrusted data: only its words are read, in memory, within fixed limits.
// Nothing in it is run, followed or treated as an instruction, and no page is rendered to a picture here.
//
// Read here: .pptx and its variants (slide text and speaker notes), .pdf, and a manual .txt/.md outline. A PDF is read
// with the "pdf" add-on (media/pdfjs.mjs) where installed; without it only text drawn with ordinary single-byte fonts
// can be read, and composite (two-byte) fonts, as used for many scripts, are refused. .ppt, .pps, .odp and .key are
// first converted by the person's LibreOffice (media/office.mjs). Encrypted and scanned documents are not supported.
// Pictures of slides are image assets (one per slide), matched by order.
import {mkdtempSync, readFileSync, rmSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {inflateRawSync, inflateSync} from 'node:zlib';
import {applyOps} from './ops.mjs';
import {EngineError} from './schema.mjs';

export const INTAKE_LIMITS = {bytes: 50 * 1024 ** 2, part: 4 * 1024 ** 2, total: 32 * 1024 ** 2, entries: 3000, slides: 100, objects: 20_000, chars: 3000};
const MANUAL = 'Paste an outline instead (one "# Title" per slide, points under it, "Notes:" for what to say), or export the deck to PPTX.';
const OOXML = ['.pptx', '.pptm', '.ppsx', '.potx'];
const refuse = (why) => { throw new EngineError('BAD_SOURCE', `${why} ${MANUAL}`); };

const clean = (s) => String(s).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
const slide = (title, points, notes) => {
  const kept = points.map(clean).filter(Boolean).slice(0, 40);
  return {title: clean(title ?? ''), points: kept, notes: clean(notes ?? '').slice(0, 2000)};
};

const budget = () => {
  let left = INTAKE_LIMITS.total;
  return (inflate, data) => {
    let out;
    try { out = inflate(data, {maxOutputLength: Math.min(INTAKE_LIMITS.part, Math.max(1, left))}); } catch { refuse('A part of the file is damaged or expands too far.'); }
    left -= out.length;
    return out;
  };
};

/** The wanted entries of a zip, found through its central directory. Entry names are never used as paths. */
const unzip = (buf, wanted) => {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0 || end + 22 > buf.length) refuse('This is not a readable PPTX.');
  const count = buf.readUInt16LE(end + 10);
  if (count > INTAKE_LIMITS.entries) refuse('The file holds too many parts.');
  const read = budget(), parts = new Map();
  let at = buf.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) refuse('This is not a readable PPTX.');
    const flags = buf.readUInt16LE(at + 8), method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20);
    const nameLength = buf.readUInt16LE(at + 28), local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    if (!wanted.test(name)) continue;
    if (flags & 1 || ![0, 8].includes(method) || local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) refuse('A part is encrypted or unreadable.');
    const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(from, from + size);
    parts.set(name, method ? read(inflateRawSync, data) : read((d) => d, data));
  }
  return parts;
};

const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};
const decode = (s) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/gi, (all, e) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()];
  const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code <= 0x10ffff ? String.fromCodePoint(code) : '';
});
const xml = (buf) => {
  const text = buf.toString('utf8');
  if (/<!(DOCTYPE|ENTITY)/i.test(text)) refuse('The file declares XML entities, which are not accepted.');
  return text;
};
const paragraphs = (text) => text.split('</a:p>').map((p) => decode([...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(''))).map(clean).filter(Boolean);
const shapes = (text) => text.split('</p:sp>').map((s) => ({kind: s.match(/<p:ph\b[^<>]*\btype="(\w+)"/)?.[1], lines: paragraphs(s)}));
const targets = (rels) => new Map([...rels.matchAll(/<Relationship\b[^<>]*>/g)].map(([tag]) => [tag.match(/\bId="([^"]+)"/)?.[1], tag.match(/\bTarget="([^"]+)"/)?.[1] ?? '']));

const parsePptx = (buf) => {
  const parts = unzip(buf, /^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/(_rels\/)?slide\d+\.xml(\.rels)?|notesSlides\/notesSlide\d+\.xml)$/);
  const get = (name) => (parts.has(name) ? xml(parts.get(name)) : '');
  const rels = targets(get('ppt/_rels/presentation.xml.rels'));
  // The order shown to an audience is the one in presentation.xml, not the file numbers.
  let names = [...get('ppt/presentation.xml').matchAll(/<p:sldId\b[^<>]*\br:id="([^"]+)"/g)].map((m) => `ppt/${(rels.get(m[1]) ?? '').replace(/^\/?(ppt\/)?/, '')}`).filter((n) => parts.has(n));
  if (!names.length) names = [...parts.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => a.match(/\d+/)[0] - b.match(/\d+/)[0]);
  if (!names.length) refuse('No slides were found.');
  if (names.length > INTAKE_LIMITS.slides) refuse(`More than ${INTAKE_LIMITS.slides} slides.`);
  return names.map((name) => {
    const all = shapes(get(name));
    const title = all.find((s) => s.kind === 'title' || s.kind === 'ctrTitle');
    const link = [...targets(get(name.replace('slides/', 'slides/_rels/') + '.rels')).values()].find((t) => /notesSlide\d+\.xml$/.test(t));
    const notes = link ? shapes(get(`ppt/notesSlides/${path.posix.basename(link)}`)).filter((s) => s.kind === 'body').flatMap((s) => s.lines).join(' ') : '';
    return slide(title?.lines.join(' '), all.filter((s) => s !== title && !['sldNum', 'dt', 'ftr'].includes(s.kind)).flatMap((s) => s.lines), notes);
  });
};

const pdfString = (token) => {
  if (token[0] === '<') return Buffer.from(token.slice(1, -1).replace(/\s/g, ''), 'hex').toString('latin1');
  const map = {n: '\n', r: '\r', t: '\t', b: '', f: ''};
  return token.slice(1, -1).replace(/\\([0-7]{1,3}|\r\n|[\s\S])/g, (_, e) => (/^[0-7]/.test(e) ? String.fromCharCode(parseInt(e, 8) & 255) : e === '\n' || e === '\r' || e === '\r\n' ? '' : map[e] ?? e));
};

/** Lines of text a page content stream draws. */
const drawn = (content) => {
  const lines = [];
  let line = '', pending = [];
  const flush = () => { if (line.trim()) lines.push(line); line = ''; };
  const TOKEN = /\((?:\\[\s\S]|[^\\()])*\)|<[0-9a-fA-F\s]*>|[[\]]|-?\d*\.?\d+|[A-Za-z'"*]+/g;
  for (const [token] of content.matchAll(TOKEN)) {
    if (token[0] === '(' || (token[0] === '<' && token.length > 1)) pending.push(pdfString(token));
    else if (/^-?[\d.]/.test(token)) { if (Number(token) < -180 && pending.length) pending.push(' '); }
    else if (token === '[' || token === ']') continue;
    else {
      if (token === "'" || token === '"' || token === 'T*' || token === 'Td' || token === 'TD' || token === 'Tm' || token === 'ET') flush();
      if (token === 'Tj' || token === 'TJ' || token === "'" || token === '"') line += pending.join('');
      pending = [];
    }
  }
  flush();
  return lines;
};

const parsePdf = (buf) => {
  const raw = buf.toString('latin1');
  if (/\/Encrypt\b/.test(raw)) refuse('The PDF is encrypted.');
  const read = budget(), objects = new Map();
  const header = /(\d{1,7})\s+\d{1,5}\s+obj\b/g;
  for (let m; (m = header.exec(raw));) {
    if (objects.size >= INTAKE_LIMITS.objects) refuse('The PDF has too many objects.');
    const end = raw.indexOf('endobj', header.lastIndex);
    if (end < 0) break;
    const body = raw.slice(header.lastIndex, end);
    const start = body.indexOf('stream');
    let stream;
    if (start >= 0) {
      const from = start + 6 + (body[start + 6] === '\r' ? 2 : 1);
      stream = {from: header.lastIndex + from, to: header.lastIndex + body.lastIndexOf('endstream')};
    }
    objects.set(Number(m[1]), {dict: start >= 0 ? body.slice(0, start) : body, stream});
    header.lastIndex = end + 6;
  }
  const bytes = (object) => {
    if (!object?.stream) return '';
    const data = buf.subarray(object.stream.from, object.stream.to);
    const filter = object.dict.match(/\/Filter\s*(\[[^\][]*\]|\/\w+)/)?.[1];
    if (!filter) return data.toString('latin1');
    return /^\[?\s*\/FlateDecode\s*\]?$/.test(filter) ? read(inflateSync, data).toString('latin1') : '';
  };
  // Newer files pack dictionaries into object streams.
  for (const object of [...objects.values()]) {
    if (!/\/Type\s*\/ObjStm\b/.test(object.dict)) continue;
    const body = bytes(object), first = Number(object.dict.match(/\/First\s+(\d+)/)?.[1]);
    const index = body.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < index.length && objects.size < INTAKE_LIMITS.objects; i += 2) {
      objects.set(index[i], {dict: body.slice(first + index[i + 1], i + 3 < index.length ? first + index[i + 3] : undefined)});
    }
  }
  if ([...objects.values()].some((o) => /\/Subtype\s*\/Type0\b/.test(o.dict))) refuse('This PDF uses composite fonts, which only the PDF add-on can read (npm run setup -- --addon pdf).');
  // Numbers are bounded and lists stop at the next bracket, so a crafted file cannot make the search quadratic.
  const numbers = (text) => (text.match(/\b\d{1,10}(?=\s{1,9}\d{1,5}\s{1,9}R)/g) ?? []).map(Number);
  const refs = (dict, key) => {
    const value = dict.match(new RegExp(`/${key}\\s*(\\[[^\\][]*\\]|\\d{1,10}\\s{1,9}\\d{1,5}\\s{1,9}R)`))?.[1];
    if (!value) return [];
    const ids = numbers(value);
    // A single reference may be to the list itself rather than to one item. It is followed once.
    const only = value.startsWith('[') ? undefined : objects.get(ids[0]);
    return only && !only.stream && /^\s*\[/.test(only.dict) ? numbers(only.dict) : ids;
  };
  const pages = [], seen = new Set();
  const walk = (id) => {
    const dict = objects.get(id)?.dict;
    if (!dict || seen.has(id) || pages.length > INTAKE_LIMITS.slides) return;
    seen.add(id);
    if (/\/Type\s*\/Pages\b/.test(dict)) refs(dict, 'Kids').forEach(walk);
    else if (/\/Type\s*\/Page\b/.test(dict)) pages.push(dict);
  };
  const root = [...objects.values()].find((o) => /\/Type\s*\/Catalog\b/.test(o.dict));
  if (root) refs(root.dict, 'Pages').forEach(walk);
  if (!pages.length) refuse('No pages could be read from this PDF.');
  if (pages.length > INTAKE_LIMITS.slides) refuse(`More than ${INTAKE_LIMITS.slides} pages.`);
  const slides = pages.map((dict) => {
    const [first = '', ...rest] = drawn(refs(dict, 'Contents').map((id) => bytes(objects.get(id))).join('\n'));
    return slide(first, rest, '');
  });
  if (slides.every((s) => !s.title && !s.points.length)) refuse('No text was found; the pages may be scanned pictures.');
  return slides;
};

/** A typed outline: "# Title" starts a slide (or a "---" line), "Notes:" begins the words to say. */
export const parseOutline = (text) => {
  const slides = [];
  for (const block of String(text).slice(0, INTAKE_LIMITS.part).split(/^[ \t]*---+[ \t\r]*$|^(?=#{1,3}\s)/m)) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const at = lines.findIndex((l) => /^notes\s*:/i.test(l));
    const [title, ...points] = at < 0 ? lines : lines.slice(0, at);
    const notes = at < 0 ? '' : lines.slice(at).join(' ').replace(/^notes\s*:/i, '');
    slides.push(slide(title?.replace(/^#{1,3}\s*/, ''), points.map((p) => p.replace(/^(?:[-*•]|\d+[.)])\s+/, '')), notes));
    if (slides.length > INTAKE_LIMITS.slides) refuse(`More than ${INTAKE_LIMITS.slides} slides.`);
  }
  return slides;
};

const EXTRACTED = (value) => {
  if (!Array.isArray(value) || !value.length || value.length > INTAKE_LIMITS.slides) refuse('The PDF adapter returned no usable pages.');
  return value.map((p) => slide(p?.title, Array.isArray(p?.points) ? p.points : [], p?.notes));
};

/** Words of a PDF through the add-on, which reads composite fonts and so many more scripts than the reader above. */
const withAddon = async (file, {env, pdfjsRun, signal}) => {
  const {readWithPdfjs} = await import('./media/pdfjs.mjs');
  const {pages} = await readWithPdfjs(path.resolve(file), 'text', {maxPages: INTAKE_LIMITS.slides, env, run: pdfjsRun, signal});
  const slides = pages.map(([first = '', ...rest]) => slide(first, rest, ''));
  if (slides.every((s) => !s.title && !s.points.length)) refuse('No text was found; the pages may be scanned pictures.');
  return slides;
};

/**
 * {format, slides: [{title, points, notes}], warnings?} from a file the person chose. `extractPdf(buffer)` replaces the
 * PDF readers. `office: false` refuses formats that need LibreOffice, for callers who may not run it.
 */
export const readPresentation = async (file, {extractPdf, env = process.env, office = true, officeRun, pdfjsRun, signal} = {}) => {
  const extension = path.extname(file).toLowerCase();
  const {NEEDS_OFFICE, convertOffice} = await import('./media/office.mjs');
  if (![...OOXML, ...NEEDS_OFFICE, '.pdf', '.txt', '.md'].includes(extension)) refuse(`${extension || 'This file type'} is not supported.`);
  const stat = statSync(file, {throwIfNoEntry: false});
  if (!stat?.isFile() || !stat.size || stat.size > INTAKE_LIMITS.bytes) refuse(`Give a file of at most ${INTAKE_LIMITS.bytes / 1024 ** 2} MB.`);
  if (NEEDS_OFFICE.includes(extension)) {
    if (!office) refuse(`${extension} files are not converted on this service.`);
    const work = mkdtempSync(path.join(tmpdir(), 'df-office-'));
    try {
      const converted = await convertOffice(file, work, {to: 'pptx', env, run: officeRun, signal});
      return {format: extension.slice(1), slides: parsePptx(readFileSync(converted)),
        warnings: [`converted from ${extension} by LibreOffice; check that no text or note was lost${extension === '.key' ? ' (its Keynote support is partial)' : ''}`]};
    } finally {
      rmSync(work, {recursive: true, force: true});
    }
  }
  const buf = readFileSync(file);
  if (OOXML.includes(extension)) return {format: 'pptx', slides: parsePptx(buf)};
  if (extension === '.pdf') {
    if (buf.toString('latin1', 0, 5) !== '%PDF-') refuse('This is not a PDF.');
    if (extractPdf) return {format: 'pdf', slides: EXTRACTED(await extractPdf(buf))};
    const {pdfAddon} = await import('./media/pdfjs.mjs');
    return {format: 'pdf', slides: pdfjsRun || pdfAddon(env) ? await withAddon(file, {env, pdfjsRun, signal}) : parsePdf(buf)};
  }
  return {format: 'outline', slides: parseOutline(buf.toString('utf8'))};
};

const words = (s) => s.split(/\s+/).filter(Boolean).length;

/** On-screen text in readable pieces, so long slides become several scenes instead of small type. */
const pieces = (points) => {
  const out = [''];
  for (const point of points) {
    const lines = point.match(/.{1,160}(?:\s|$)|.{1,160}/g).map((x) => x.trim());
    for (const line of lines) {
      const now = out.at(-1);
      if (now && (now.length + line.length > 220 || now.split('\n').length >= 5)) out.push(line);
      else out[out.length - 1] = now ? `${now}\n${line}` : line;
    }
  }
  return out;
};

/**
 * An editable proposal: {ops, storyboard, mapping: [{slide, sceneId, assetId?}], missing, warnings}.
 * `images` are asset ids of slide pictures in slide order (null to skip one). Speaker notes are the narration.
 */
export const planSlides = (doc, {slides, images = []} = {}) => {
  if (!Array.isArray(slides) || !slides.length || slides.length > INTAKE_LIMITS.slides) refuse('There are no slides to use.');
  const used = new Set(doc.timeline.scenes.flatMap((s) => [s.id, ...(s.layers ?? []).map((l) => l.id), ...(s.narration ?? []).map((n) => n.id)]));
  const id = (base) => { for (let n = 1; ; n++) if (!used.has(`${base}${n}`)) { used.add(`${base}${n}`); return `${base}${n}`; } };
  const ops = [], storyboard = [], mapping = [], missing = [], warnings = [];
  for (const [i, s] of slides.entries()) {
    const assetId = images[i] ?? undefined;
    if (assetId && !doc.assets.some((a) => a.id === assetId && a.kind === 'image')) throw new EngineError('BAD_REQUEST', `slide ${i + 1}: "${assetId}" is not an imported picture`);
    const parts = pieces(s.points);
    const speaking = Math.max(4, (words(s.notes) || words(`${s.title} ${s.points.join(' ')}`)) / 2.5);
    const each = Math.round(Math.max(3, speaking / parts.length) * 100) / 100;
    for (const [k, body] of parts.entries()) {
      const sceneId = id('slide');
      const layers = [];
      if (assetId) layers.push({id: id('sl'), type: 'image', assetId, fit: 'contain'});
      // A supplied slide picture already shows its own words.
      else {
        if (s.title) layers.push({id: id('sl'), type: 'title', text: s.title, box: {x: 0.07, y: 0.08, w: 0.86, h: 0.2}});
        if (body) layers.push({id: id('sl'), type: 'text', text: body, box: {x: 0.07, y: 0.32, w: 0.86, h: 0.55}});
      }
      const say = k === 0 ? s.notes : '';
      const narration = [];
      for (const [j, text] of (say.match(/.{1,480}(?:\s|$)|.{1,480}/g) ?? []).entries()) narration.push({id: id('sn'), text: text.trim(), ...(j ? {} : {at: 0})});
      const duration = k === 0 && s.notes ? Math.round(speaking * 100) / 100 : each;
      ops.push({op: 'addScene', scene: {id: sceneId, title: s.title.slice(0, 70) || `Slide ${i + 1}`, role: 'explain', duration, layers, narration}});
      storyboard.push({id: `board-${sceneId}`, sceneId, text: [s.title, body, say].filter(Boolean).join('\n').slice(0, 2000) || `Slide ${i + 1}`, seconds: duration, shots: [{id: `${sceneId}-shot1`, at: 0, seconds: duration, camera: 'wide', direction: `Slide ${i + 1}`, ...(assetId ? {assetId} : {})}]});
      mapping.push({slide: i + 1, sceneId, ...(assetId ? {assetId} : {})});
    }
    if (!assetId) missing.push({slide: i + 1, required: false, description: 'A picture of this slide, if its design or charts should be seen'});
    if (!s.title && !s.points.length && !assetId) warnings.push(`Slide ${i + 1} has no readable text; supply its picture or remove the scene.`);
  }
  ops.push({op: 'setStoryboard', storyboard: [...(doc.storyboard ?? []), ...storyboard]});
  applyOps(doc, ops);
  return {ops, storyboard, mapping, missing, warnings};
};
