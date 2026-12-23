// A .cube 3D LUT, read as data and written out again from the parsed numbers, so nothing from the given file except
// finite numbers reaches ffmpeg.
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {filterPath} from './system-ffmpeg.mjs';

const MAX_BYTES = 8 * 1024 * 1024;
const bad = (message) => new EngineError('BAD_REQUEST', `this .cube LUT cannot be used: ${message}`);

export const parseCube = (text) => {
  if (typeof text !== 'string' || !text.trim()) throw bad('give the text of the file');
  if (text.length > MAX_BYTES) throw bad('it is larger than 8 MB');
  let size = 0;
  let domain = {min: [0, 0, 0], max: [1, 1, 1]};
  const values = [];
  const triple = (words, line) => {
    const numbers = words.map(Number);
    if (numbers.length !== 3 || !numbers.every(Number.isFinite)) throw bad(`line ${line} needs three numbers`);
    return numbers;
  };
  for (const [i, raw] of text.replace(/^﻿/, '').split(/\r?\n/).entries()) {
    const words = raw.trim().split(/\s+/);
    if (!words[0] || words[0].startsWith('#') || words[0] === 'TITLE') continue;
    if (words[0] === 'LUT_3D_SIZE') {
      size = Number(words[1]);
      if (!Number.isInteger(size) || size < 2 || size > 65) throw bad('LUT_3D_SIZE must be 2 to 65');
    } else if (words[0] === 'DOMAIN_MIN') domain.min = triple(words.slice(1), i + 1);
    else if (words[0] === 'DOMAIN_MAX') domain.max = triple(words.slice(1), i + 1);
    else if (/^[A-Za-z_]/.test(words[0])) throw bad(`"${words[0].slice(0, 30)}" is not supported; only 3D LUTs are`);
    else values.push(triple(words, i + 1));
    if (values.length > 65 ** 3) throw bad('it holds too many rows');
  }
  if (!size || values.length !== size ** 3) throw bad(`it needs LUT_3D_SIZE and exactly size cubed rows, and has ${values.length}`);
  if (!domain.max.every((v, i) => v > domain.min[i])) throw bad('DOMAIN_MAX must be above DOMAIN_MIN');
  return {size, domain, values};
};

export const writeCube = ({size, domain, values}) => [`LUT_3D_SIZE ${size}`, `DOMAIN_MIN ${domain.min.join(' ')}`, `DOMAIN_MAX ${domain.max.join(' ')}`,
  ...values.map((v) => v.join(' '))].join('\n') + '\n';

/** A new graded copy of a clip or picture; `-n` keeps any original from being replaced. */
export const lutArgs = (input, output, cube, {video}) => {
  const from = path.resolve(input), to = path.resolve(output);
  if (from === to) throw new EngineError('BAD_REQUEST', 'the output must be a new file, not the original');
  return ['-v', 'error', '-n', '-protocol_whitelist', 'file', '-i', from, '-vf', `lut3d=file=${filterPath(cube)}`,
    ...(video ? ['-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart'] : ['-frames:v', '1']), to];
};
