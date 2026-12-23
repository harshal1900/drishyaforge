// Segments are stream-copied only when ffprobe says they agree; otherwise the join re-encodes. No media.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {render} from '../engine/render/index.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const doc = {...emptyDocument(), timeline: {fps: 25, scenes: [{id: 'a', duration: 1, layers: []}, {id: 'b', duration: 1, layers: []}]}};
const picture = (over = {}) => ({streams: [{codec_type: 'video', codec_name: 'h264', width: 1152, height: 648, pix_fmt: 'yuv420p', r_frame_rate: '25/1', time_base: '1/12800', ...over}]});

const run = async (t, {probe, fail = () => false}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-streams-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const joins = [];
  let seen = 0;
  await render({projectDir: dir, doc, formats: ['landscape'], outDir: path.join(dir, 'out')}, {
    engineHash: () => 'engine', creditsFor: () => 'credits\n',
    createRenderer: async () => ({
      picture: async ({output}) => writeFileSync(output, 'segment'), audio: async ({output}) => writeFileSync(output, 'sound'),
      still: async ({output}) => writeFileSync(output, 'still'), close: async () => {},
    }),
    ffmpeg: async (args) => {
      if (args.includes('concat')) {
        const video = args[args.indexOf('-c:v') + 1];
        joins.push(video);
        if (fail(video)) throw new Error('join failed');
      }
      if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'joined');
      return {stderr: ''};
    },
    ffprobe: async (file) => probe(file.includes('segments') ? seen++ : undefined),
  });
  return {joins, manifest: JSON.parse(readFileSync(path.join(dir, 'out/manifest.json'), 'utf8'))};
};

test('matching segments are copied', async (t) => {
  const {joins, manifest} = await run(t, {probe: () => picture()});
  assert.deepEqual([joins, manifest.joins.landscape], [['copy'], 'copy']);
});

test('a segment that differs or cannot be read is re-encoded, and the manifest says why', async (t) => {
  for (const [probe, why] of [[(n) => picture(n ? {pix_fmt: 'yuv444p'} : {}), /differs in pix_fmt/], [() => { throw new Error('broken'); }, /could not be checked/]]) {
    const {joins, manifest} = await run(t, {probe});
    assert.deepEqual([joins, manifest.joins.landscape], [['libx264'], 're-encode']);
    assert.match(manifest.warnings.join(), why);
  }
});

test('a failed stream copy falls back to re-encoding', async (t) => {
  const {joins, manifest} = await run(t, {probe: () => picture(), fail: (video) => video === 'copy'});
  assert.deepEqual([joins, manifest.joins.landscape], [['copy', 'libx264'], 're-encode']);
});
