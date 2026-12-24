// Node strips the types from a TypeScript file itself, except under node_modules. An installed copy of the engine does
// that for its own src/ folder, with Node's own stripper, so there is nothing to build. In a checkout this does nothing.
// Import TypeScript only through `source`: a static import is loaded before the hook below exists.
import {readFileSync} from 'node:fs';
import module from 'node:module';
import {fileURLToPath} from 'node:url';

const src = new URL('../src/', import.meta.url).href;

const strip = (code) => {
  // Older supported Node calls this experimental and would say so in the output of every command.
  const warn = process.emitWarning;
  process.emitWarning = () => {};
  try { return module.stripTypeScriptTypes(code); } finally { process.emitWarning = warn; }
};

if (src.includes('/node_modules/')) {
  module.registerHooks({
    load(url, context, next) {
      if (!url.startsWith(src) || !url.endsWith('.ts')) return next(url, context);
      return {format: 'module', shortCircuit: true, source: strip(readFileSync(fileURLToPath(url), 'utf8'))};
    },
  });
}

/** A module of the engine's src/ folder, e.g. source('timeline/plan.ts'). */
export const source = (relative) => import(new URL(relative, src).href);
