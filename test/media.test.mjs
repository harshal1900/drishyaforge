import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {deflateSync} from 'node:zlib';
import {mediaProblems} from '../scripts/lib/media.mjs';

// A solid-colour PNG made here, so no picture has to be stored or downloaded.
const crc = (b) => { let c, n = ~0; for (const x of b) { c = (n ^ x) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; n = (n >>> 8) ^ c; } return ~n >>> 0; };
const chunk = (type, data) => { const t = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); t.copy(out, 4); out.writeUInt32BE(crc(t), 8 + data.length); return out; };
/** `color` is [r, g, b], or a function (x, y) => [r, g, b] for a pattern. */
export const png = (w, h, color) => {
  const at = typeof color === 'function' ? color : () => color;
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const rows = Array.from({length: h}, (_, y) => Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({length: w}, (_, x) => at(x, y)).flat())]));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
};

const setup = (records) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-media-'));
  mkdirSync(path.join(dir, 'assets'));
  writeFileSync(path.join(dir, 'assets', 'a.png'), png(8, 4, [200, 80, 40]));
  if (records) writeFileSync(path.join(dir, 'assets', 'provenance.json'), JSON.stringify({files: records}));
  return dir;
};
const spec = (layer, camera) => ({episode: 'x', scenes: [{id: 's', template: 'story', props: {beats: [{at: [0, 0], heading: 'h', view: 'media', layers: [{file: 'episodes/x/assets/a.png', width: 8, height: 4, ...layer}], camera}]}}]});
const record = {author: 'Test', source: 'generated in test', license: 'CC0', origin: 'original'};

test('media layer with a record passes', () => {
  assert.deepEqual(mediaProblems(spec({box: {x: 0, y: 0, w: 1, h: 1}}, [{at: [0, 0.5], box: {x: 0.2, y: 0.2, w: 0.5, h: 0.5}}]), setup({'assets/a.png': record})), []);
});

test('a layer without a provenance record is reported', () => {
  assert.ok(mediaProblems(spec({}), setup()).some((p) => p.includes('no record')));
});

test('incomplete record, bad origin, missing file, bad box and path escape are reported', () => {
  const dir = setup({'assets/a.png': {author: 'x', origin: 'stolen'}, 'assets/b.png': record});
  const p = mediaProblems(spec({file: 'episodes/x/assets/b.png', box: {x: 0.5, y: 0, w: 0.8, h: 1}}, [{at: [0, 0], box: {x: 0, y: 0, w: 2, h: 1}}]), dir).join('\n');
  assert.match(p, /b\.png does not exist/);
  assert.match(p, /box must lie within/);
  assert.match(p, /camera box/);
  assert.match(mediaProblems(spec({}), dir).join('\n'), /origin must be|needs author/);
  assert.match(mediaProblems(spec({file: 'episodes/x/assets/../../secret.png'}), dir).join('\n'), /must be episodes/);
  assert.match(mediaProblems(spec({file: 'episodes/y/assets/a.png'}), dir).join('\n'), /must be episodes\/x/);
});

test('portrait boxes and camera are validated too', () => {
  const dir = setup({'assets/a.png': record});
  const bad = {x: 0, y: 0, w: 1, h: 1.5};
  const s = spec({portrait: {box: bad, crop: bad}});
  s.scenes[0].props.beats[0].portraitCamera = [{at: [0, 0], box: bad}];
  const p = mediaProblems(s, dir).join('\n');
  assert.match(p, /portrait\.box must lie/);
  assert.match(p, /portrait\.crop must lie/);
  assert.match(p, /camera box/);
});
