// Frame sizes, cache keys and locks of the timeline renderer. Heavy steps are replaced; no media is made.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {emptyDocument} from '../engine/schema.mjs';
import {canvasSize} from '../engine/output.mjs';
import {render} from '../engine/render/index.mjs';
import {sliceScene} from '../src/timeline/plan.ts';

const temp = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-cache-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
};
const document = (sizes) => ({
  ...emptyDocument(), timeline: {fps: 25, scenes: [{id: 'a', duration: 1, layers: []}, {id: 'b', duration: 1, layers: []}]},
  ...(sizes ? {brief: {...emptyDocument().brief, export: {sizes}}} : {}),
});
const fakes = (seen = []) => ({
  engineHash: () => 'engine', creditsFor: () => 'credits\n',
  ffmpeg: async (args) => { if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'joined'); return {stderr: ''}; },
  createRenderer: async () => ({
    picture: async ({output, props}) => { seen.push(props); writeFileSync(output, 'segment'); },
    audio: async ({output}) => writeFileSync(output, 'sound'), still: async ({output}) => writeFileSync(output, 'still'), close: async () => {},
  }),
});

test('a scene slice keeps the custom frame sizes', () => {
  const sizes = {landscape: {width: 1440, height: 720}};
  assert.deepEqual(sliceScene(document(sizes), 'b').doc.brief.export, {sizes});
  assert.equal(sliceScene(document(), 'b').doc.brief.export, undefined);
});

test('segments and the manifest have the exact custom dimensions, and only that shape is redrawn when they change', async (t) => {
  const dir = temp(t), seen = [];
  const options = {projectDir: dir, formats: ['landscape', 'vertical'], quality: 'final', outDir: path.join(dir, 'out')};
  const run = (sizes) => render({...options, doc: document(sizes)}, fakes(seen));
  const manifest = () => JSON.parse(readFileSync(path.join(dir, 'out/manifest.json'), 'utf8'));

  await run({landscape: {width: 1440, height: 720}, vertical: {width: 720, height: 1440}});
  // What timelineMetadata reads from the segment input.
  assert.deepEqual(seen.map((p) => [p.format, p.doc.brief.export.sizes[p.format], p.doc.timeline.fps]), [
    ...Array(2).fill(['landscape', {width: 1440, height: 720}, 25]), ...Array(2).fill(['vertical', {width: 720, height: 1440}, 25]),
  ]);
  assert.deepEqual(manifest().output.landscape, {width: 1440, height: 720, fps: 25, resolution: '1080p'});
  assert.deepEqual(manifest().output.vertical, {width: 720, height: 1440, fps: 25, resolution: '1080p'});

  seen.length = 0;
  await run({landscape: {width: 1280, height: 720}, vertical: {width: 720, height: 1440}});
  assert.deepEqual(seen.map((p) => p.format), ['landscape', 'landscape']);
  assert.equal(manifest().output.landscape.height, 720);

  seen.length = 0;
  await run(undefined);
  assert.equal(seen.length, 4);
  assert.deepEqual(manifest().output.vertical, {...canvasSize('vertical'), fps: 25, resolution: '1080p'});
});
