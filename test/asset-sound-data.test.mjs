import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {checkAtlas, checkFont, clearedImport, findSound} from '../engine/assets/index.mjs';

const code = (c) => (e) => e.code === c;

test('sound search rejects no-derivatives and short items', async () => {
  const hit = (id, license, duration) => ({kind: 'audio', title: 'calm music', duration, rights: {license, version: '4.0', type: 'audio', creator: 'A', itemId: id, sourcePage: 'https://example.org/p', evidence: {url: 'https://example.org/l', checkedAt: '2026-01-01'}}});
  const providers = [{id: 'free', kinds: ['audio'], search: async () => [hit('nd', 'CC-BY-ND', 90), hit('short', 'CC-BY', 5), hit('ok', 'CC-BY', 90)]}];
  const found = await findSound({mood: 'calm', minSeconds: 30}, {providers, allowNetwork: true});
  assert.equal(found.selected.rights.itemId, 'ok');
  assert.deepEqual(found.rejected.map((r) => r.rights.itemId), ['nd']);
});

test('a cleared file needs how, who, what and real audio bytes', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-sound-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'a.mp3');
  writeFileSync(file, Buffer.from('ID3 not real audio'));
  const said = {obtained: 'creator-download', creator: 'C', sourcePage: 'https://soundcloud.com/c/t', license: 'CC-BY-4.0', confirmedBy: 'owner', note: 'download button on the page'};
  assert.equal(clearedImport(file, said).rights.status, 'licensed');
  assert.throws(() => clearedImport('https://soundcloud.com/c/t', said), code('RIGHTS_REFUSED'));
  for (const change of [{obtained: 'stream-capture'}, {note: ''}, {license: 'free'}, {sourcePage: undefined}]) assert.throws(() => clearedImport(file, {...said, ...change}), code('RIGHTS_REFUSED'));
  writeFileSync(file, 'plain text');
  assert.throws(() => clearedImport(file, said), code('BAD_MEDIA'));
});

test('font tables are bounded and restricted embedding is refused', () => {
  const font = (flags, offset = 28) => {
    const data = Buffer.alloc(64);
    data.writeUInt32BE(0x00010000, 0);
    data.writeUInt16BE(1, 4);
    data.write('OS/2', 12);
    data.writeUInt32BE(offset, 20);
    data.writeUInt32BE(10, 24);
    data.writeUInt16BE(flags, 36);
    return data;
  };
  assert.deepEqual(checkFont(font(0)), {format: 'ttf', embedding: 'installable'});
  assert.throws(() => checkFont(font(2)), code('RIGHTS_REFUSED'));
  assert.throws(() => checkFont(font(0, 60)), code('BAD_MEDIA'));
  assert.throws(() => checkFont(Buffer.alloc(64)), code('BAD_MEDIA'));
});

test('an atlas is bounded data with no paths or extra keys', () => {
  const atlas = {schemaVersion: 1, image: 's.png', frames: {a: {x: 0, y: 0, w: 8, h: 8}}, animations: {walk: {frames: ['a'], fps: 12}}};
  const size = {width: 8, height: 8};
  assert.deepEqual(checkAtlas(JSON.stringify(atlas), size), atlas);
  for (const change of [{image: '../s.png'}, {script: 'x'}, {frames: {a: {x: 1, y: 0, w: 8, h: 8}}}, {animations: {walk: {frames: ['toString'], fps: 1}}}]) {
    assert.throws(() => checkAtlas({...atlas, ...change}, size), code('BAD_MEDIA'));
  }
  assert.throws(() => checkAtlas('{"schemaVersion":1,"image":"s.png","frames":{"__proto__":{}}}', size), code('BAD_MEDIA'));
});
