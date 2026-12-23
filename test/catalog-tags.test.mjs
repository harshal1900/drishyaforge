// Catalogue dedupe, tags and search on a temporary JSON file only.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {openCatalog} from '../engine/assets/catalog.mjs';

test('the same content is held once, tags merge and filter, and first rights are kept', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'df-catalog-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const item = {kind: 'image', title: 'Hill', sha256: 'h1', tags: ['Nature'], rights: {license: 'CC0', provider: 'wikimedia', itemId: 'image-1'}};
  openCatalog(dir).add(item);
  const again = openCatalog(dir).add({...item, tags: ['sky'], rights: {license: 'OWNED'}});
  assert.equal(again.reused, true);
  const catalog = openCatalog(dir);
  assert.equal(catalog.all().length, 1);
  assert.equal(catalog.all()[0].rights.license, 'CC0');
  assert.deepEqual(catalog.all()[0].tags, ['nature', 'sky']);
  assert.equal(catalog.search('hill', {tags: ['SKY']}).length, 1);
  assert.equal(catalog.search('', {tags: ['water']}).length, 0);
  assert.deepEqual(catalog.tag('h1', {add: ['water'], remove: ['sky']}).tags, ['nature', 'water']);
  assert.equal(openCatalog(dir).search('water').length, 1);
  assert.throws(() => catalog.tag('nothing', {}), {code: 'NOT_FOUND'});
});
