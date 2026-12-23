// Optional engine modules. Each is loaded on first use; a missing one is reported as unavailable, never imitated.
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const at = (relative) => new URL(relative, import.meta.url);
export const moduleExists = (relative) => existsSync(fileURLToPath(at(relative)));

const optional = (relative) => {
  let loading;
  return () => (loading ??= moduleExists(relative)
    ? import(at(relative).href).catch((error) => { console.error(`${relative} failed to load: ${error.message}`); return null; })
    : Promise.resolve(null));
};

export const defaultModules = () => ({
  brain: optional('../engine/brain/index.mjs'),
  templates: optional('../engine/templates/index.mjs'),
  audio: optional('../engine/audio/index.mjs'),
  assets: optional('../engine/assets/index.mjs'),
  renderer: () => moduleExists('../engine/render/index.mjs'),
  probe: () => moduleExists('../engine/media/probe.mjs'),
});
