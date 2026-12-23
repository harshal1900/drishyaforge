// Decides what an imported file really is, from its bytes, before anything else reads it. The extension must
// agree with the content. Only listed types pass: archives, SVG (it can carry scripts and links), playlists and
// anything unrecognised are refused (SVG passes only in the cleaned form engine/assets/svg.mjs writes). Video and audio facts come from the ffprobe that ships with Remotion.
import {execFile} from 'node:child_process';
import {closeSync, lstatSync, openSync, readFileSync, readSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {sanitizeSvg, SVG_LIMITS} from '../assets/svg.mjs';
import {EngineError} from '../schema.mjs';

const MB = 1024 ** 2;
export const LIMITS = {
  bytes: {video: 4096 * MB, audio: 512 * MB, image: 64 * MB, font: 32 * MB, document: 5 * MB},
  seconds: 4 * 3600,
  side: {image: 16384, video: 8192},
  pixels: 80e6,
};

// extension -> [kind, the signatures allowed for it]
const TYPES = {
  '.png': ['image', ['png']], '.jpg': ['image', ['jpeg']], '.jpeg': ['image', ['jpeg']], '.webp': ['image', ['webp']], '.gif': ['image', ['gif']],
  '.mp4': ['video', ['isom']], '.m4v': ['video', ['isom']], '.mov': ['video', ['isom', 'quicktime']], '.webm': ['video', ['matroska']], '.mkv': ['video', ['matroska']],
  '.wav': ['audio', ['wave']], '.mp3': ['audio', ['mp3']], '.m4a': ['audio', ['isom']], '.aac': ['audio', ['adts']], '.flac': ['audio', ['flac']], '.ogg': ['audio', ['ogg']], '.opus': ['audio', ['ogg']],
  '.ttf': ['font', ['ttf']], '.otf': ['font', ['otf']], '.woff': ['font', ['woff']], '.woff2': ['font', ['woff2']],
  '.txt': ['document', ['text']], '.md': ['document', ['text']], '.srt': ['document', ['text']], '.vtt': ['document', ['text']], '.json': ['document', ['text']],
};
const ARCHIVES = [[0, 'PK\x03\x04'], [0, 'PK\x05\x06'], [0, 'Rar!'], [0, '7z\xbc\xaf'], [0, '\x1f\x8b'], [0, 'BZh'], [0, '\xfd7zXZ'], [257, 'ustar']];

const bad = (message) => new EngineError('BAD_MEDIA', message);

/** The content's signature, or null when it is nothing we accept. */
export const sniff = (head) => {
  const is = (offset, text) => head.subarray(offset, offset + text.length).equals(Buffer.from(text, 'latin1'));
  if (ARCHIVES.some(([o, s]) => is(o, s))) return 'archive';
  if (is(0, '\x89PNG\r\n\x1a\n')) return 'png';
  if (is(0, '\xff\xd8\xff')) return 'jpeg';
  if (is(0, 'GIF87a') || is(0, 'GIF89a')) return 'gif';
  if (is(0, 'RIFF') && is(8, 'WEBP')) return 'webp';
  if (is(0, 'RIFF') && is(8, 'WAVE')) return 'wave';
  if (is(4, 'ftyp')) return 'isom';
  if (['moov', 'mdat', 'wide', 'free'].some((a) => is(4, a))) return 'quicktime';
  if (is(0, '\x1aE\xdf\xa3')) return 'matroska';
  if (is(0, 'fLaC')) return 'flac';
  if (is(0, 'OggS')) return 'ogg';
  if (head[0] === 0xff && (head[1] & 0xf6) === 0xf0) return 'adts';
  if (is(0, 'ID3') || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && (head[1] & 0x06) !== 0)) return 'mp3';
  if (is(0, '\x00\x01\x00\x00') || is(0, 'true')) return 'ttf';
  if (is(0, 'OTTO')) return 'otf';
  if (is(0, 'wOFF')) return 'woff';
  if (is(0, 'wOF2')) return 'woff2';
  return null;
};

const jpegSize = (buf) => {
  let turned = false;
  for (let i = 2; i + 9 < buf.length; ) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xff) { i++; continue; }
    const length = buf.readUInt16BE(i + 2);
    // EXIF orientation 5 to 8 means the picture is shown on its side.
    if (marker === 0xe1 && buf.toString('latin1', i + 4, i + 10) === 'Exif\0\0') turned ||= exifTurned(buf.subarray(i + 10, i + 2 + length));
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const height = buf.readUInt16BE(i + 5), width = buf.readUInt16BE(i + 7);
      return turned ? {width: height, height: width} : {width, height};
    }
    i += 2 + length;
  }
  return null;
};
const exifTurned = (tiff) => {
  if (tiff.length < 14) return false;
  const little = tiff.toString('latin1', 0, 2) === 'II';
  const u16 = (o) => (little ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
  const ifd = little ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);
  if (ifd + 2 > tiff.length) return false;
  for (let n = u16(ifd), o = ifd + 2; n-- > 0 && o + 12 <= tiff.length; o += 12) if (u16(o) === 0x0112) return u16(o + 8) >= 5 && u16(o + 8) <= 8;
  return false;
};

/** Width and height read from the file header, or null. */
export const imageSize = (buf, type) => {
  if (type === 'png') return buf.length >= 24 && buf.toString('latin1', 12, 16) === 'IHDR' ? {width: buf.readUInt32BE(16), height: buf.readUInt32BE(20)} : null;
  if (type === 'gif') return buf.length >= 10 ? {width: buf.readUInt16LE(6), height: buf.readUInt16LE(8)} : null;
  if (type === 'jpeg') return jpegSize(buf);
  if (type !== 'webp' || buf.length < 30) return null;
  const chunk = buf.toString('latin1', 12, 16);
  if (chunk === 'VP8X') return {width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1};
  if (chunk === 'VP8L') { const bits = buf.readUInt32LE(21); return {width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1}; }
  if (chunk === 'VP8 ') return {width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff};
  return null;
};

/** Runs the bundled ffprobe with an argument array (no shell) and returns its standard output. */
export const bundledFfprobe = (args, {signal} = {}) => new Promise((resolve, reject) => {
  const cli = path.join(path.dirname(createRequire(import.meta.url).resolve('@remotion/cli/package.json')), 'remotion-cli.js');
  execFile(process.execPath, [cli, 'ffprobe', ...args], {timeout: 60_000, maxBuffer: 8 * MB, signal},
    (error, stdout) => (error ? reject(error) : resolve(stdout)));
});

// Local files only: a container must not be able to make ffprobe open a network address.
export const ffprobeArgs = (file) => ['-v', 'error', '-protocol_whitelist', 'file', '-print_format', 'json', '-show_format', '-show_streams', path.resolve(file)];

const ratio = (text) => {
  const [a, b = 1] = String(text ?? '').split('/').map(Number);
  return a > 0 && b > 0 ? +(a / b).toFixed(3) : undefined;
};

export const readStreams = (json, kind) => {
  const streams = Array.isArray(json?.streams) ? json.streams : [];
  // Cover art is stored as a video stream; it is not footage.
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = streams.find((s) => s.codec_type === 'audio');
  if (kind === 'video' ? !video && !audio : !audio) throw bad(`no playable ${kind} stream`);
  const duration = Number(json.format?.duration ?? video?.duration ?? audio?.duration);
  if (!(duration > 0)) throw bad('the duration is unknown; re-save or normalise the file first');
  if (duration > LIMITS.seconds) throw bad(`longer than ${LIMITS.seconds / 3600} hours`);
  if (kind === 'audio' || !video) return {kind: 'audio', duration: +duration.toFixed(3), hasAudio: true};
  const rotation = Number(video.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? video.tags?.rotate ?? 0);
  const turned = Math.abs(rotation) % 180 === 90;
  const facts = {kind: 'video', width: turned ? video.height : video.width, height: turned ? video.width : video.height, duration: +duration.toFixed(3), hasAudio: !!audio};
  const fps = ratio(video.avg_frame_rate) ?? ratio(video.r_frame_rate);
  return fps ? {...facts, fps} : facts;
};

const checkSize = ({width, height}, kind) => {
  if (!(width > 0 && height > 0)) throw bad('width and height cannot be read');
  if (width > LIMITS.side[kind] || height > LIMITS.side[kind] || width * height > LIMITS.pixels) throw bad(`${width}x${height} is too large`);
};

/** `ffprobe` is injectable: (args, {signal}) -> Promise<JSON text>. */
export const probe = async (file, {ffprobe = bundledFfprobe, signal} = {}) => {
  const extension = path.extname(file).toLowerCase();
  if (extension === '.svg') {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size > SVG_LIMITS.bytes) throw bad('SVG refused: not a regular file within the size limit');
    const data = readFileSync(file);
    const made = sanitizeSvg(data);
    if (!made.data.equals(data)) throw bad('SVG refused: it has not been through the cleaner; import it with the engine');
    return {kind: 'image', width: made.width, height: made.height};
  }
  if (!Object.hasOwn(TYPES, extension)) throw bad(`"${extension}" files are not accepted`);
  const [kind, allowed] = TYPES[extension];
  let stat;
  try { stat = lstatSync(file); } catch { throw bad('the file cannot be read'); }
  if (!stat.isFile()) throw bad('not a regular file');
  if (!stat.size || stat.size > LIMITS.bytes[kind]) throw bad(`a ${kind} file must be between 1 byte and ${LIMITS.bytes[kind] / MB} MB`);
  const head = Buffer.alloc(Math.min(512, stat.size));
  const fd = openSync(file, 'r');
  try { readSync(fd, head, 0, head.length, 0); } finally { closeSync(fd); }
  const type = sniff(head);
  if (type === 'archive') throw bad('archives are not accepted; unpack it and import the files');

  if (kind === 'document') {
    const data = readFileSync(file);
    let text;
    try { text = new TextDecoder('utf-8', {fatal: true}).decode(data); } catch { throw bad('not UTF-8 text'); }
    // Signatures such as "true" or "free" are also ordinary words, so only archives and the text checks apply.
    if (text.includes('\0')) throw bad('the content is not plain text');
    return {kind};
  }
  if (!allowed.includes(type)) throw bad(`the content does not match the ${extension} extension`);
  if (kind === 'font') return {kind};
  if (kind === 'image') {
    const size = imageSize(readFileSync(file), type);
    checkSize(size ?? {}, kind);
    return {kind, ...size};
  }
  let json;
  try { json = JSON.parse(await ffprobe(ffprobeArgs(file), {signal})); } catch { throw bad('the file is damaged or cannot be decoded'); }
  const facts = readStreams(json, kind);
  if (facts.kind === 'video') checkSize(facts, 'video');
  return facts;
};
