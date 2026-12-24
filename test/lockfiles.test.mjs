// The lockfiles as written: what they pin and where it comes from. This reads files only; it is not an audit,
// and it says nothing about whether the pinned versions work together (docs/VA-001.md).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {addonNames} from '../engine/addons.mjs';
import {atLeast, VOICE_FLOORS} from '../scripts/lib/readiness.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const json = (file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));
const FOLDERS = ['.', 'mcp', 'tts', 'capture', ...addonNames().map((name) => `addons/${name}`)];
const installed = (lock) => Object.entries(lock.packages).filter(([key]) => key);

test('every locked package comes from the public registry with a checksum', () => {
  for (const folder of FOLDERS) {
    for (const [key, entry] of installed(json(`${folder}/package-lock.json`))) {
      if (entry.link || entry.inBundle) continue;
      assert.match(String(entry.resolved), /^https:\/\/registry\.npmjs\.org\//, `${folder}: ${key}`);
      assert.match(String(entry.integrity), /^sha512-/, `${folder}: ${key}`);
    }
  }
});

test('each lockfile matches what its package.json asks for', () => {
  for (const folder of FOLDERS) {
    const wanted = json(`${folder}/package.json`), locked = json(`${folder}/package-lock.json`).packages[''];
    for (const kind of ['dependencies', 'devDependencies']) assert.deepEqual(locked[kind] ?? {}, wanted[kind] ?? {}, `${folder}: ${kind}`);
  }
});

test('VA-001: no copy of an affected library below its patched release is locked anywhere', () => {
  for (const folder of FOLDERS) {
    for (const [key, entry] of installed(json(`${folder}/package-lock.json`))) {
      const name = key.split('node_modules/').at(-1);
      if (Object.hasOwn(VOICE_FLOORS, name)) assert.ok(atLeast(entry.version, VOICE_FLOORS[name]), `${folder}: ${key} ${entry.version}`);
    }
  }
});
