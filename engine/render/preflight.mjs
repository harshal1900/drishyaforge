// Checks a document and its source files before anything heavy starts, and stages the files a render needs.
import {constants, copyFileSync, mkdirSync, realpathSync, statSync} from 'node:fs';
import path from 'node:path';
import {hashFile} from '../store.mjs';
import {assertValid, EngineError, FORMATS} from '../schema.mjs';

export const checkRequest = ({doc, formats, quality}) => {
  assertValid(doc);
  if (!['preview', 'final'].includes(quality)) throw new EngineError('BAD_REQUEST', 'quality must be preview or final');
  if (!Array.isArray(formats) || !formats.length || !formats.every((f) => FORMATS.includes(f))) throw new EngineError('BAD_REQUEST', `choose formats from: ${FORMATS.join(', ')}`);
  if (!doc.timeline.scenes.length) throw new EngineError('NOTHING_TO_RENDER', 'the timeline has no scenes');
  return [...new Set(formats)];
};

/** Only the assets something on the timeline or the sound tracks actually uses. */
export const usedAssets = (doc) => {
  const {logoAssetId, font} = doc.brief.brand ?? {};
  const ids = new Set([
    ...doc.timeline.scenes.flatMap((s) => [...(s.layers ?? []).map((l) => l.assetId), ...(s.narration ?? []).map((n) => n.assetId)]),
    ...doc.audio.music.map((m) => m.assetId), ...doc.audio.sfx.map((m) => m.assetId),
    ...(doc.audio.tracks ?? []).map((t) => t.assetId),
    logoAssetId, font,
  ]);
  if (logoAssetId && !doc.assets.some((a) => a.id === logoAssetId && a.kind === 'image')) throw new EngineError('VALIDATION_FAILED', 'brand.logoAssetId needs an imported image');
  return doc.assets.filter((a) => ids.has(a.id));
};

/** The real path of a project file; refuses anything that resolves outside the project, links included. */
export const sourcePath = (projectDir, asset) => {
  let real, base;
  try {
    base = realpathSync(projectDir);
    real = realpathSync(path.join(base, asset.file));
  } catch {
    throw new EngineError('ASSET_MISSING', `the file of asset "${asset.id}" is missing`);
  }
  if (!real.startsWith(base + path.sep)) throw new EngineError('PATH_OUTSIDE_PROJECT', `asset "${asset.id}" points outside the project`);
  if (!statSync(real).isFile()) throw new EngineError('ASSET_MISSING', `asset "${asset.id}" is not a file`);
  return real;
};

/**
 * Copies used sources into a per-job public folder under content-addressed names, so the originals are only
 * read and a staged name changes exactly when the content does. Returns asset id to staged path and hash.
 */
export const stageAssets = async (projectDir, assets, stageDir) => {
  const files = {}, hashes = {};
  mkdirSync(path.join(stageDir, 'a'), {recursive: true});
  // Every file is checked before the first is copied.
  const sources = [];
  for (const asset of assets) {
    const source = sourcePath(projectDir, asset);
    const digest = await hashFile(source);
    if (asset.sha256 && asset.sha256.replace(/^sha256:/, '') !== digest) throw new EngineError('ASSET_CHANGED', `the file of asset "${asset.id}" is not the one that was imported`);
    sources.push({asset, source, digest});
  }
  for (const {asset, source, digest} of sources) {
    const extension = /^\.[a-z0-9]{1,5}$/i.test(path.extname(source)) ? path.extname(source).toLowerCase() : '';
    const staged = `a/${digest.slice(0, 24)}${extension}`;
    copyFileSync(source, path.join(stageDir, staged), constants.COPYFILE_FICLONE);
    files[asset.id] = staged;
    hashes[asset.id] = digest;
  }
  return {files, hashes};
};
