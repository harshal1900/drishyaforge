// Fonts and sprite atlases are data: checked for shape and bounds, never executed. A font's own embedding flag is
// reported; it does not replace the font's licence.
import {EngineError} from '../schema.mjs';

const bad = (message) => new EngineError('BAD_MEDIA', message);
const FONT_BYTES = 32 * 1024 ** 2;

/** {format, embedding}. embedding is 'installable' | 'preview-print' | 'editable' | 'unknown'; restricted fonts are refused. */
export const checkFont = (data) => {
  if (!Buffer.isBuffer(data) || data.length < 44 || data.length > FONT_BYTES) throw bad('a font is between 44 bytes and 32 MB');
  const tag = data.toString('latin1', 0, 4);
  if (tag === 'wOFF' || tag === 'wOF2') {
    if (data.readUInt32BE(8) !== data.length) throw bad('the font length does not match its header');
    // Compressed tables are not opened here, so the embedding flag stays unknown.
    return {format: tag === 'wOFF' ? 'woff' : 'woff2', embedding: 'unknown'};
  }
  const format = tag === 'OTTO' ? 'otf' : tag === 'true' || tag === '\0\x01\0\0' ? 'ttf' : null;
  if (!format) throw bad('not a TrueType, OpenType or WOFF font');
  const count = data.readUInt16BE(4);
  if (!count || count > 256 || 12 + count * 16 > data.length) throw bad('the font table list is broken');
  const tables = new Map();
  for (let i = 0, at = 12; i < count; i++, at += 16) {
    const offset = data.readUInt32BE(at + 8), length = data.readUInt32BE(at + 12);
    if (offset + length > data.length) throw bad('a font table points outside the file');
    tables.set(data.toString('latin1', at, at + 4), {offset, length});
  }
  const os2 = tables.get('OS/2');
  if (!os2 || os2.length < 10) return {format, embedding: 'unknown'};
  const flags = data.readUInt16BE(os2.offset + 8) & 0xf;
  if (flags === 2) throw new EngineError('RIGHTS_REFUSED', 'the font forbids embedding');
  return {format, embedding: flags & 8 ? 'editable' : flags & 4 ? 'preview-print' : 'installable'};
};

const NAME = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/;
const only = (value, keys, what) => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((k) => !keys.includes(k))) throw bad(`${what} may only have: ${keys.join(', ')}`);
};
const named = (value, limit, what) => {
  only(value, Object.keys(value ?? {}), what);
  const entries = Object.entries(value);
  if (!entries.length || entries.length > limit || !entries.every(([k]) => NAME.test(k) && !['constructor', 'prototype'].includes(k))) throw bad(`${what} needs 1 to ${limit} plain names`);
  return entries;
};

/**
 * Sprite atlas, version 1: {schemaVersion, image, frames: {name: {x, y, w, h}}, animations?: {name: {frames, fps}}}.
 * `image` is a file name beside it; `size` is that image's {width, height}. Returns a fresh copy.
 */
export const checkAtlas = (json, size) => {
  if (typeof json === 'string' && json.length > 1024 ** 2) throw bad('the atlas is too large');
  let atlas;
  try { atlas = typeof json === 'string' ? JSON.parse(json) : structuredClone(json); } catch { throw bad('the atlas is not plain JSON'); }
  only(atlas, ['schemaVersion', 'image', 'frames', 'animations'], 'an atlas');
  if (atlas.schemaVersion !== 1) throw bad('unknown atlas version');
  if (typeof atlas.image !== 'string' || !NAME.test(atlas.image) || !/\.(png|webp)$/i.test(atlas.image)) throw bad('image must be a .png or .webp file name, without a path');
  if (!(size?.width > 0 && size?.height > 0)) throw bad('the image size is needed');
  for (const [name, f] of named(atlas.frames, 4096, 'frames')) {
    only(f, ['x', 'y', 'w', 'h'], `frame ${name}`);
    if (![f.x, f.y, f.w, f.h].every(Number.isInteger) || f.x < 0 || f.y < 0 || f.w < 1 || f.h < 1 || f.x + f.w > size.width || f.y + f.h > size.height) throw bad(`frame ${name} is outside the image`);
  }
  if (atlas.animations !== undefined) {
    for (const [name, a] of named(atlas.animations, 256, 'animations')) {
      only(a, ['frames', 'fps'], `animation ${name}`);
      if (!Array.isArray(a.frames) || !a.frames.length || a.frames.length > 1024 || !a.frames.every((f) => Object.hasOwn(atlas.frames, f)) || !(a.fps > 0 && a.fps <= 60)) throw bad(`animation ${name} needs known frames and an fps up to 60`);
    }
  }
  return atlas;
};
