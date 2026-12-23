// Brings in a rig from someone else: plain JSON only, size and nesting limited, validated before anything keeps it.
import {checkAtlas} from './assets/data.mjs';
import {validateRig} from './rig.mjs';
import {EngineError} from './schema.mjs';

export const IMPORT_LIMITS = Object.freeze({bytes: 512 * 1024, depth: 8, values: 50000});
const UNSAFE_KEYS = ['__proto__', 'constructor', 'prototype'];
const fail = (message, details) => { throw new EngineError('BAD_REQUEST', message, details); };

/** `content` is the text or bytes of a rig file. Returns the rig, or throws saying what is wrong with it. */
export const parseRig = (content) => {
  if (typeof content !== 'string' && !(content instanceof Uint8Array)) fail('a rig file is JSON text');
  const bytes = Buffer.from(content);
  if (bytes.length > IMPORT_LIMITS.bytes) fail(`a rig file is at most ${IMPORT_LIMITS.bytes} bytes`);
  let rig;
  try { rig = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')); } catch { fail('the rig file is not valid JSON'); }
  // Walked without recursion, so a deeply nested file cannot exhaust the stack.
  const queue = [[rig, 0]];
  for (let seen = 0; queue.length; seen++) {
    const [value, depth] = queue.pop();
    if (seen > IMPORT_LIMITS.values || depth > IMPORT_LIMITS.depth) fail('the rig file is too large or too deeply nested');
    if (value === null || typeof value !== 'object') continue;
    for (const key of Object.keys(value)) {
      if (UNSAFE_KEYS.includes(key)) fail(`the rig file may not use the key "${key}"`);
      queue.push([value[key], depth + 1]);
    }
  }
  const problems = validateRig(rig);
  if (problems.length) fail(`the rig is invalid: ${problems[0].path} ${problems[0].message}`, problems);
  return rig;
};

/**
 * The project's rigs with this one added, ready for the setCharacters operation. It must say its licence, and the
 * pictures its atlases use must already be imported image assets (that import checks the file and its rights).
 */
export const importRig = (doc, content, {replace = false} = {}) => {
  const rig = parseRig(content);
  if (!rig.license?.trim()) fail('say under what licence this rig may be used ("license")');
  for (const atlas of rig.atlases ?? []) {
    const image = (doc.assets ?? []).find((a) => a.id === atlas.assetId && a.kind === 'image');
    if (!image) fail(`import the image "${atlas.assetId}" before the rig that uses it`);
    // The sprites must lie inside the picture that is really there, not only inside the size the rig claims.
    const frames = Object.fromEntries(Object.entries(atlas.sprites ?? {}));
    if (image.width && Object.keys(frames).length) checkAtlas({schemaVersion: 1, image: 'atlas.png', frames}, image);
  }
  const rigs = doc.characters ?? [];
  if (!replace && rigs.some((r) => r.id === rig.id)) fail(`this project already has a rig "${rig.id}"; pass replace to change it`);
  return {rig, characters: [...rigs.filter((r) => r.id !== rig.id), rig]};
};
