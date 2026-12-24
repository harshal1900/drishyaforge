// Pictures of an image or of footage as raw RGB, through FFmpeg writing PNG files that are read back here. PNG carries
// its own size, so a clip with a rotation flag needs no guessing. Only filters the bundled FFmpeg has are used.
import {mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {inflateSync} from 'node:zlib';
import {EngineError} from '../schema.mjs';

export const SIDE = 640;
export const MAX_SAMPLES = 600;

/** An 8-bit, non-interlaced RGB or RGBA PNG to {width, height, data} in RGB. */
export const decodePng = (bytes) => {
  const bad = () => new EngineError('TOOL_FAILED', 'a sampled picture could not be read');
  if (bytes.length < 45 || bytes.toString('latin1', 1, 4) !== 'PNG') throw bad();
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20), channels = {2: 3, 6: 4}[bytes[25]];
  if (bytes[24] !== 8 || bytes[28] !== 0 || !channels || !width || !height || width > 4096 || height > 4096) throw bad();
  const parts = [];
  for (let at = 8; at + 12 <= bytes.length; ) {
    const length = bytes.readUInt32BE(at);
    if (bytes.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(bytes.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(parts), {maxOutputLength: (stride + 1) * height});
  if (raw.length !== (stride + 1) * height) throw bad();
  const pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const a = x >= channels ? pixels[i - channels] : 0, b = y ? pixels[i - stride] : 0, c = y && x >= channels ? pixels[i - stride - channels] : 0;
      let guess = 0;
      if (filter === 1) guess = a;
      else if (filter === 2) guess = b;
      else if (filter === 3) guess = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        guess = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter) throw bad();
      pixels[i] = raw[y * (stride + 1) + 1 + x] + guess;
    }
  }
  if (channels === 3) return {width, height, data: pixels};
  const data = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) data.set(pixels.subarray(i * 4, i * 4 + 3), i * 3);
  return {width, height, data};
};

/** The EXIF orientation of a JPEG, 1 when it says nothing. */
export const exifOrientation = (bytes) => {
  for (let i = 2; bytes[0] === 0xff && i + 4 < bytes.length && bytes[i] === 0xff; ) {
    const length = bytes.readUInt16BE(i + 2);
    if (bytes[i + 1] === 0xe1 && bytes.toString('latin1', i + 4, i + 10) === 'Exif\0\0') {
      const tiff = bytes.subarray(i + 10, i + 2 + length);
      if (tiff.length < 14) return 1;
      const little = tiff.toString('latin1', 0, 2) === 'II';
      const u16 = (o) => (little ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
      const ifd = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
      if (ifd + 2 > tiff.length) return 1;
      for (let n = u16(ifd), o = ifd + 2; n-- > 0 && o + 12 <= tiff.length; o += 12) if (u16(o) === 0x0112) return u16(o + 8) >= 1 && u16(o + 8) <= 8 ? u16(o + 8) : 1;
      return 1;
    }
    if (bytes[i + 1] === 0xda) break;
    i += 2 + length;
  }
  return 1;
};

/** A picture shown the way its EXIF orientation says, which is how the composition shows it. */
export const orient = ({width, height, data}, orientation) => {
  if (orientation < 2) return {width, height, data};
  const turned = orientation >= 5, w = turned ? height : width, h = turned ? width : height;
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sx = turned ? y : x, sy = turned ? x : y;
    if ([2, 3, 7, 8].includes(orientation)) sx = width - 1 - sx;
    if ([3, 4, 6, 7].includes(orientation)) sy = height - 1 - sy;
    out.set(data.subarray((sy * width + sx) * 3, (sy * width + sx) * 3 + 3), (y * w + x) * 3);
  }
  return {width: w, height: h, data: out};
};

const scale = `scale=${SIDE}:${SIDE}:force_original_aspect_ratio=decrease,format=rgb24`;
export const stillArgs = (input, output) => ['-v', 'error', '-y', '-protocol_whitelist', 'file', '-noautorotate', '-i', input, '-frames:v', '1', '-vf', scale, '-f', 'image2', output];
export const footageArgs = (input, pattern, {from, seconds, rate}) => ['-v', 'error', '-y', '-protocol_whitelist', 'file',
  '-ss', String(from), '-t', String(seconds), '-i', input, '-an', '-vf', scale, '-r', String(rate), '-f', 'image2', pattern];

/**
 * `[{t, picture}]`: one for an image; for footage, samples at `rate` per second from `from` to `to` in source
 * seconds. `run(args, {signal})` runs FFmpeg.
 */
export const samplePictures = async ({file, kind, from = 0, to, rate = 2, run, signal}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-subjects-'));
  try {
    if (kind === 'image') {
      const out = path.join(dir, 'still.png');
      await run(stillArgs(path.resolve(file), out), {signal});
      let picture = readPicture(out);
      const head = readFileSync(file);
      if (head[0] === 0xff && head[1] === 0xd8) picture = orient(picture, exifOrientation(head));
      return [{t: 0, picture}];
    }
    const seconds = Math.max(1 / rate, to - from);
    // Rounded before use, so the times reported are those of the pictures taken.
    const each = Math.max(0.001, Math.floor(Math.min(rate, MAX_SAMPLES / seconds) * 1000) / 1000);
    await run(footageArgs(path.resolve(file), path.join(dir, '%06d.png'), {from, seconds, rate: each}), {signal});
    const names = readdirSync(dir).filter((n) => /^\d{6}\.png$/.test(n)).sort().slice(0, MAX_SAMPLES + 1);
    if (!names.length) throw new EngineError('TOOL_FAILED', 'no picture could be taken from the clip');
    return names.map((name, i) => ({t: Math.round((from + i / each) * 1000) / 1000, picture: readPicture(path.join(dir, name))}));
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
};

const readPicture = (file) => {
  let bytes;
  try { bytes = readFileSync(file); } catch { throw new EngineError('TOOL_FAILED', 'no picture could be taken from the file'); }
  return decodePng(bytes);
};
