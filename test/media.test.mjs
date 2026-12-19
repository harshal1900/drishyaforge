import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {mediaProblems} from '../scripts/lib/media.mjs';
import {png} from '../scripts/lib/png.mjs';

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
