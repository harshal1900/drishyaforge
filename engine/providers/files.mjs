// Checks on returned media: the bytes must be what they claim to be before a file is written.
import {createHash} from 'node:crypto';
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {EngineError} from '../schema.mjs';

const ascii = (data, from, to) => data.toString('latin1', from, to);
const SIGNATURES = {
  '.png': (d) => d.readUInt32BE(0) === 0x89504e47,
  '.jpg': (d) => d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff,
  '.webp': (d) => ascii(d, 0, 4) === 'RIFF' && ascii(d, 8, 12) === 'WEBP',
  '.wav': (d) => ascii(d, 0, 4) === 'RIFF' && ascii(d, 8, 12) === 'WAVE',
  '.mp3': (d) => ascii(d, 0, 3) === 'ID3' || (d[0] === 0xff && (d[1] & 0xe0) === 0xe0),
  '.mp4': (d) => ascii(d, 4, 8) === 'ftyp',
};

const unusable = (message) => Object.assign(new EngineError('PROVIDER_FAILED', message), {billable: true});

export const sniff = (data, allowed) => {
  const found = allowed.find((ext) => data.length > 12 && SIGNATURES[ext](data));
  if (!found) throw unusable(`the service returned something that is not ${allowed.join(' or ')}`);
  return found;
};

export const save = (dir, data, {prefix, extension}) => {
  const sha256 = createHash('sha256').update(data).digest('hex');
  mkdirSync(dir, {recursive: true});
  const file = path.join(dir, `${prefix}-${sha256.slice(0, 16)}${extension}`);
  writeFileSync(file, data);
  return {file, sha256};
};

/** 16-bit mono PCM as a WAV file. */
export const wavFromPcm = (pcm, rate) => {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
};

/** {data, seconds}. Streaming servers leave the sizes unset, so they are rewritten from what arrived. */
export const readWav = (input) => {
  sniff(input, ['.wav']);
  const data = Buffer.from(input);
  let at = 12, byteRate = 0;
  while (at + 8 <= data.length) {
    const id = ascii(data, at, at + 4);
    let size = data.readUInt32LE(at + 4);
    if (id === 'fmt ' && at + 20 <= data.length) byteRate = data.readUInt32LE(at + 16);
    if (id === 'data') {
      size = Math.min(size, data.length - at - 8);
      data.writeUInt32LE(size, at + 4);
      data.writeUInt32LE(data.length - 8, 4);
      if (!byteRate || !size) break;
      return {data, seconds: size / byteRate};
    }
    at += 8 + size + (size % 2);
  }
  throw unusable('the service returned a WAV file with no sound');
};
