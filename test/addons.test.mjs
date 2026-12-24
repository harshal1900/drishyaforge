import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {addonDir, resolveAddon} from '../engine/addons.mjs';

test('add-ons resolve from their own folder and names cannot leave it', (t) => {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'df-addons-')));
  t.after(() => rmSync(base, {recursive: true, force: true}));
  const env = {DRISHYAFORGE_ADDONS: base};
  assert.equal(addonDir('subject', env), path.join(base, 'subject'));
  assert.equal(resolveAddon('subject', 'demo', env), null);
  const pkg = path.join(base, 'subject', 'node_modules', 'demo');
  mkdirSync(pkg, {recursive: true});
  writeFileSync(path.join(base, 'subject', 'package.json'), '{}');
  writeFileSync(path.join(pkg, 'package.json'), '{"name":"demo","main":"index.js"}');
  writeFileSync(path.join(pkg, 'index.js'), '');
  assert.equal(resolveAddon('subject', 'demo', env), path.join(pkg, 'index.js'));
  for (const name of ['..', 'a/b', '', 'A']) assert.throws(() => addonDir(name, env));
});
