// Content hashes for reusing finished scenes. A scene's key covers its self-contained input (which names its
// files by content), the shape, the quality and the code that draws it.
import {createHash} from 'node:crypto';
import {existsSync, readdirSync, readFileSync, rmSync, statSync} from 'node:fs';
import path from 'node:path';
import {root} from '../../scripts/lib/workspace.mjs';
import {alive} from './lock.mjs';

const stable = (value) => (Array.isArray(value) ? value.map(stable)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => [k, stable(value[k])])) : value);

const filesUnder = (target) => (!existsSync(target) ? [] : statSync(target).isDirectory()
  ? readdirSync(target).sort().flatMap((f) => filesUnder(path.join(target, f))) : [target]);

/** Only what draws a timeline picture: an edit to the episode templates does not throw these scenes away. */
export const ENGINE_SOURCES = ['src/timeline', 'src/characters', 'src/studio/dialogue.ts', 'characters', 'config/studio.json', 'engine/rig.mjs', 'engine/rig-pose.mjs', 'engine/rig-stage.mjs', 'engine/timing.mjs', 'engine/style.mjs', 'engine/render/heavy.mjs', 'engine/render/audio.mjs', 'src/index.ts', 'src/Root.tsx', 'package-lock.json'];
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

/** Working folders of renders whose process is gone, such as one that was killed. */
export const clearWorkDirs = (cacheDir) => {
  for (const name of readdirSync(cacheDir)) {
    const pid = /^render-(\d+)-/.exec(name)?.[1];
    if (pid && !alive(Number(pid))) rmSync(path.join(cacheDir, name), {recursive: true, force: true});
  }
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
