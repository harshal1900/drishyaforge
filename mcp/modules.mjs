// Parts of the engine that may not be installed. They load on first use, so the rest of the server works without them.
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {EngineError} from '../engine/schema.mjs';

export const MODULES = {
  media: '../engine/media/probe.mjs',
  render: '../engine/render/index.mjs',
  planner: '../engine/brain/index.mjs',
  templates: '../engine/templates/index.mjs',
  assets: '../engine/assets/index.mjs',
  providers: '../engine/providers/index.mjs',
};

const urlOf = (name) => new URL(MODULES[name], import.meta.url);

/** The module, or null when it is not installed. A module that is present but broken still throws. */
export const loadModule = async (name) => (existsSync(fileURLToPath(urlOf(name))) ? import(urlOf(name).href) : null);

export const need = async (load, name, fn) => {
  const loaded = await load(name);
  if (!loaded || (fn && typeof loaded[fn] !== 'function')) throw new EngineError('NOT_AVAILABLE', `this engine installation has no ${name} support`);
  return loaded;
};
