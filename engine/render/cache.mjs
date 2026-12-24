// Content hashes for reusing finished scenes. A scene's key covers its self-contained input (which names its
// files by content), the shape, the quality and the code that draws it.
import {createHash} from 'node:crypto';
import {existsSync, lstatSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {root} from '../../scripts/lib/workspace.mjs';
import {elsewhere, OWNER, ownedBy, writtenAt} from '../owner.mjs';

const stable = (value) => (Array.isArray(value) ? value.map(stable)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => [k, stable(value[k])])) : value);

const filesUnder = (target) => (!existsSync(target) ? [] : statSync(target).isDirectory()
  ? readdirSync(target).sort().flatMap((f) => filesUnder(path.join(target, f))) : [target]);

/** Only what draws a timeline picture. The episode templates are among it: a `legacy` layer is drawn by them. */
export const ENGINE_SOURCES = ['src/timeline', 'src/characters', 'src/studio', 'src/story', 'src/templates', 'src/Episode.tsx', 'src/registry.ts', 'engine/legacy-layer.mjs', 'characters', 'config/studio.json', 'engine/output.mjs', 'engine/rig.mjs', 'engine/rig-pose.mjs', 'engine/rig-stage.mjs', 'engine/timing.mjs', 'engine/speech-times.mjs', 'engine/text-break.mjs', 'engine/ramp.mjs', 'engine/framing.mjs', 'engine/style.mjs', 'engine/fonts/index.mjs', 'engine/render/heavy.mjs', 'engine/render/audio.mjs', 'src/index.ts', 'src/Root.tsx', 'package-lock.json', 'package.json']; // an installed package has no lockfile
/** What draws a legacy episode's picture: the same code, less the project timeline that episodes never use. */
export const EPISODE_SOURCES = ENGINE_SOURCES.filter((s) => s !== 'src/timeline' && s !== 'package.json');

export const engineHash = (base = root, sources = ENGINE_SOURCES, platform = `${process.platform}-${process.arch}`) => {
  // Installed fonts and the browser differ between systems, so a copied cache is not taken as this machine's.
  const hash = createHash('sha256').update(platform).update('\0');
  for (const file of sources.flatMap((s) => filesUnder(path.join(base, s)))) hash.update(path.relative(base, file)).update('\0').update(readFileSync(file)).update('\0');
  return hash.digest('hex').slice(0, 16);
};

/** A name for anything else kept between renders, from all that goes into it. */
export const cacheKey = (value) => createHash('sha256').update(JSON.stringify(stable(value))).digest('hex').slice(0, 24);

export const segmentKey = ({props, canvas, scale, crf, engine}) =>
  createHash('sha256').update(JSON.stringify(stable({props, canvas, scale, crf, engine}))).digest('hex').slice(0, 24);

/** Removes segments nobody has used for a while, and leftovers of stopped runs. */
export const prune = (dir, keep, {maxAgeMs = 14 * 24 * 3600 * 1000, now = Date.now()} = {}) => {
  if (!existsSync(dir)) return 0;
  let removed = 0;
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    // Another render may rename or remove a file between the listing and here.
    const seen = statSync(file, {throwIfNoEntry: false});
    if (keep.has(file) || !/\.(mp4|wav|png|json)$/.test(name) || !seen || now - seen.mtimeMs < maxAgeMs) continue;
    rmSync(file, {force: true});
    removed++;
  }
  return removed;
};

const WORK = new RegExp(`^render-${OWNER}-`);
/** Whether a work folder's render is still going, or null for a name that is not one. */
const rendering = (cacheDir, name) => {
  const found = WORK.exec(name);
  if (!found) return null;
  const seen = statSync(path.join(cacheDir, name), {throwIfNoEntry: false});
  return !!seen && ownedBy(Number(found[1]), writtenAt(seen), {place: found[2]});
};

/** Working folders of renders whose process is gone, such as one that was killed. One made elsewhere is left to `recover`. */
export const clearWorkDirs = (cacheDir) => {
  for (const name of readdirSync(cacheDir)) {
    if (rendering(cacheDir, name) === false && !elsewhere(WORK.exec(name)[2])) rmSync(path.join(cacheDir, name), {recursive: true, force: true});
  }
};

/** Records what a running render relies on, in its own working folder, so nothing removes it meanwhile. */
export const pin = (cacheDir, workDir, files) => {
  const file = path.join(workDir, 'pins.json');
  writeFileSync(`${file}.tmp`, JSON.stringify([...files].map((f) => path.relative(cacheDir, f))));
  renameSync(`${file}.tmp`, file);
};
/** Everything the renders that are still running have pinned. */
export const pinned = (cacheDir) => {
  const held = new Set();
  for (const name of existsSync(cacheDir) ? readdirSync(cacheDir) : []) {
    if (!rendering(cacheDir, name)) continue;
    try {
      for (const file of JSON.parse(readFileSync(path.join(cacheDir, name, 'pins.json'), 'utf8'))) held.add(path.join(cacheDir, file));
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return held;
};

// Only what a render can make again. Recorded voices (tts), sources, revisions and exports are never looked at.
const REMAKEABLE = ['segments', 'sound', 'stills'];
const entries = (dir) => {
  // A link is never followed, so nothing outside the cache can be listed.
  const seen = lstatSync(dir, {throwIfNoEntry: false});
  if (!seen) return [];
  if (seen.isDirectory()) return readdirSync(dir).flatMap((name) => entries(path.join(dir, name)));
  return seen.isFile() && /\.(mp4|wav|png|json)$/.test(dir) ? [{file: dir, bytes: seen.size, used: seen.mtimeMs}] : [];
};

/**
 * Keeps one project's cache under `maxBytes` and drops what nobody used for `maxAgeMs`, least recently used first.
 * Files a running render pinned, or used within `graceMs`, stay even when that leaves the cache over its quota.
 */
export const pruneCache = (cacheDir, {maxBytes = 20 * 2 ** 30, maxAgeMs = 14 * 24 * 3600 * 1000, graceMs = 10 * 60_000, now = Date.now()} = {}) => {
  const files = REMAKEABLE.flatMap((dir) => entries(path.join(cacheDir, dir))).sort((a, b) => a.used - b.used);
  let bytes = files.reduce((sum, f) => sum + f.bytes, 0), removed = 0;
  for (const {file, bytes: size, used} of files) {
    if (now - used < maxAgeMs && bytes <= maxBytes) break;
    const seen = statSync(file, {throwIfNoEntry: false});
    if (!seen || now - seen.mtimeMs < graceMs || pinned(cacheDir).has(file)) continue;
    rmSync(file, {force: true});
    bytes -= size;
    removed++;
  }
  return {removed, bytes};
};

/**
 * Which episode files each scene's picture depends on (used by scripts/chunks.mjs). A file named by a scene
 * belongs to the scenes that name it; a file nobody names may be read indirectly, so it belongs to all of them.
 * Sound files never change a picture.
 */
export const mediaByScene = (scenes, files) => {
  const picture = files.filter((f) => !/\.(wav|mp3|m4a)$/i.test(f));
  const texts = scenes.map((scene) => JSON.stringify(scene));
  const named = (text, file) => text.includes(JSON.stringify(file).slice(1, -1));
  const shared = picture.filter((file) => !texts.some((text) => named(text, file)));
  return texts.map((text) => picture.filter((file) => shared.includes(file) || named(text, file)));
};
