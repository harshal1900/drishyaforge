// The renderer's code bundle, built once for each version of the code, dependencies and system, and shared between
// projects. A project's files are never put in the shared copy: each job gets its own copy with them added.
import {randomBytes} from 'node:crypto';
import {constants, cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync} from 'node:fs';
import path from 'node:path';
import {engineHash} from './cache.mjs';
import {elsewhere, OWNER, ownedBy, TAG, writtenAt} from '../owner.mjs';

/** Wider than the segment cache's list: the bundle holds every composition the entry point registers. */
export const BUNDLE_SOURCES = ['src', 'characters', 'config', 'engine/timing.mjs', 'engine/style.mjs', 'package.json', 'package-lock.json', 'tsconfig.json'];
export const bundleKey = () => engineHash(undefined, BUNDLE_SOURCES);

const BUILDING = new RegExp(String.raw`\.${OWNER}-[0-9a-f]+\.partial$`);

const clear = (cacheRoot, keep, maxAgeMs) => {
  for (const name of readdirSync(cacheRoot)) {
    const full = path.join(cacheRoot, name);
    const builder = BUILDING.exec(name);
    const seen = statSync(full, {throwIfNoEntry: false});
    if (!seen) continue;
    // A builder elsewhere cannot be asked, so its folder waits as long as an unused bundle does.
    const old = Date.now() - seen.mtimeMs > maxAgeMs;
    if (builder ? (elsewhere(builder[2]) ? old : !ownedBy(Number(builder[1]), writtenAt(seen))) : name !== keep && old) rmSync(full, {recursive: true, force: true});
  }
};

/**
 * Makes `dest` a servable bundle holding the files of `publicDir`. `build({publicDir, outDir})` runs only when no
 * bundle for `key` is kept. Answers whether one was.
 */
export const prepareBundle = async ({cacheRoot, key, publicDir, dest, build, maxAgeMs = 14 * 24 * 3600 * 1000}) => {
  mkdirSync(cacheRoot, {recursive: true});
  const kept = path.join(cacheRoot, key);
  const reused = existsSync(path.join(kept, 'index.html'));
  if (!reused) {
    const partial = `${kept}.${TAG}-${randomBytes(3).toString('hex')}.partial`;
    const empty = path.join(partial, 'empty'), outDir = path.join(partial, 'bundle');
    mkdirSync(empty, {recursive: true});
    try {
      await build({publicDir: empty, outDir});
      // Another render may have finished the same build first; its copy is as good.
      try { renameSync(outDir, kept); } catch (error) { if (!existsSync(path.join(kept, 'index.html'))) throw error; }
    } finally {
      rmSync(partial, {recursive: true, force: true});
    }
  }
  utimesSync(kept, new Date(), new Date());
  clear(cacheRoot, key, maxAgeMs);
  const options = {recursive: true, mode: constants.COPYFILE_FICLONE};
  cpSync(kept, dest, options);
  cpSync(publicDir, path.join(dest, 'public'), options);
  return {reused};
};
