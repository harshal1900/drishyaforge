// A .cube LUT (3D or 1D), read as data and written out again from the parsed numbers, so nothing from the given file except
// finite numbers reaches ffmpeg.
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {filterPath} from './system-ffmpeg.mjs';

const MAX_BYTES = 8 * 1024 * 1024;
const bad = (message) => new EngineError('BAD_REQUEST', `this .cube LUT cannot be used: ${message}`);

export const parseCube = (text) => {
  if (typeof text !== 'string' || !text.trim()) throw bad('give the text of the file');
  if (text.length > MAX_BYTES) throw bad('it is larger than 8 MB');
  let size = 0, dimensions = 3;
  let domain = {min: [0, 0, 0], max: [1, 1, 1]};
  const values = [];
  const triple = (words, line) => {
    const numbers = words.map(Number);
    if (numbers.length !== 3 || !numbers.every(Number.isFinite)) throw bad(`line ${line} needs three numbers`);
    return numbers;
  };
  for (const [i, raw] of text.replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
    const words = raw.trim().split(/\s+/);
    if (!words[0] || words[0].startsWith('#') || words[0] === 'TITLE') continue;
    if (words[0] === 'LUT_3D_SIZE' || words[0] === 'LUT_1D_SIZE') {
      if (size) throw bad('only one LUT per file is supported');
      dimensions = words[0] === 'LUT_3D_SIZE' ? 3 : 1;
      size = Number(words[1]);
      const most = dimensions === 3 ? 65 : 65_536;
      if (!Number.isInteger(size) || size < 2 || size > most) throw bad(`${words[0]} must be 2 to ${most}`);
    } else if (words[0] === 'DOMAIN_MIN') domain.min = triple(words.slice(1), i + 1);
    else if (words[0] === 'DOMAIN_MAX') domain.max = triple(words.slice(1), i + 1);
    else if (/^[A-Za-z_]/.test(words[0])) throw bad(`"${words[0].slice(0, 30)}" is not supported`);
    else values.push(triple(words, i + 1));
    if (values.length > 65 ** 3) throw bad('it holds too many rows');
  }
  if (!size || values.length !== size ** dimensions) throw bad(`it needs LUT_3D_SIZE (size cubed rows) or LUT_1D_SIZE (size rows), and has ${values.length} rows`);
  if (!domain.max.every((v, i) => v > domain.min[i])) throw bad('DOMAIN_MAX must be above DOMAIN_MIN');
  return {size, dimensions, domain, values};
};

export const writeCube = ({size, dimensions = 3, domain, values}) => [`LUT_${dimensions}D_SIZE ${size}`, `DOMAIN_MIN ${domain.min.join(' ')}`, `DOMAIN_MAX ${domain.max.join(' ')}`,
  ...values.map((v) => v.join(' '))].join('\n') + '\n';

const INTERPOLATION = {3: ['tetrahedral', 'trilinear', 'nearest'], 1: ['linear', 'cubic', 'nearest']};

/** How a LUT is applied: {filter, strength, interpolation}. Refused values never reach ffmpeg. */
export const lutSettings = ({dimensions = 3}, {strength = 1, interpolation} = {}) => {
  if (!Number.isFinite(strength) || strength <= 0 || strength > 1) throw new EngineError('BAD_REQUEST', 'strength must be above 0 and at most 1');
  const allowed = INTERPOLATION[dimensions];
  if (interpolation !== undefined && !allowed.includes(interpolation)) throw new EngineError('BAD_REQUEST', `interpolation must be one of: ${allowed.join(', ')}`);
  const filter = `lut${dimensions}d`;
  return {filter, strength, interpolation: interpolation ?? allowed[0], needs: strength < 1 ? [filter, 'split', 'blend', 'format'] : [filter]};
};

/** A new graded copy of a clip or picture; `-n` keeps any original from being replaced. */
export const lutArgs = (input, output, cube, {video, settings = lutSettings({})}) => {
  const from = path.resolve(input), to = path.resolve(output);
  if (from === to) throw new EngineError('BAD_REQUEST', 'the output must be a new file, not the original');
  const {filter, strength, interpolation} = settings;
  const look = `${filter}=file=${filterPath(cube)}:interp=${interpolation}`;
  // At part strength the graded picture is laid over the untouched one; blend's first input is the top.
  const planes = video ? 'gbrp' : 'gbrap';
  const graph = strength < 1
    ? ['-filter_complex', `[0:v:0]format=${planes},split[a][b];[b]${look},format=${planes}[g];[g][a]blend=all_mode=normal:all_opacity=${Math.round(strength * 1000) / 1000}[v]`, '-map', '[v]']
    : ['-vf', look, ...(video ? ['-map', '0:v:0'] : [])];
  return ['-v', 'error', '-n', '-protocol_whitelist', 'file', '-i', from, ...graph,
    ...(video ? ['-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart'] : ['-frames:v', '1']), to];
};
