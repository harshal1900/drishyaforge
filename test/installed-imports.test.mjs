// Node refuses to load TypeScript from under node_modules, so what an installed copy uses to mix and derive sound must
// not import it, directly or through another module. Only the source is read.
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const imports = (file) => [...readFileSync(file, 'utf8').matchAll(/^(?:import|export)\b[^;]*?from\s*'(\.[^']*)'|^import\s*'(\.[^']*)'/gm)]
  .map((m) => path.resolve(path.dirname(file), m[1] ?? m[2]));
const typescriptBehind = (file, seen = new Set()) => {
  if (/\.tsx?$/.test(file)) return [path.relative(root, file)];
  if (seen.has(file)) return [];
  seen.add(file);
  return imports(file).flatMap((next) => typescriptBehind(next, seen));
};

test('the mixer and media tools reach no TypeScript through their imports', () => {
  // The episode plan reads the episode templates' own sound list and is only used from a checkout (npm run video).
  const modules = ['audio', 'media'].flatMap((dir) => readdirSync(path.join(root, 'engine', dir))
    .filter((f) => f.endsWith('.mjs') && f !== 'soundtrack-plan.mjs').map((f) => path.join(root, 'engine', dir, f)));
  for (const file of modules) assert.deepEqual(typescriptBehind(file), [], path.relative(root, file));
});
