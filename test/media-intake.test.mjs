import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {imageSize, probe, readStreams, sniff} from '../engine/media/probe.mjs';
import {extractAudioArgs, normalizeArgs, proxyArgs} from '../engine/media/transform.mjs';
import {parseTranscript, transcriptOps} from '../engine/media/transcript.mjs';
import {transcribe, transcriptionCapabilities} from '../engine/media/transcribe.mjs';

const pngHeader = (width, height) => {
  const b = Buffer.alloc(33);
  b.write('\x89PNG\r\n\x1a\n', 'latin1'); b.writeUInt32BE(13, 8); b.write('IHDR', 12);
  b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20);
  return b;
};
const file = (t, name, data) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-media-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  writeFileSync(path.join(dir, name), data);
  return path.join(dir, name);
};
const code = (c) => (error) => error.code === c;

test('reads image size and refuses mismatched, archived, SVG and unknown files', async (t) => {
  assert.deepEqual(await probe(file(t, 'a.png', pngHeader(640, 360))), {kind: 'image', width: 640, height: 360});
  await assert.rejects(probe(file(t, 'a.jpg', pngHeader(1, 1))), code('BAD_MEDIA'));
  await assert.rejects(probe(file(t, 'big.png', pngHeader(20000, 20000))), code('BAD_MEDIA'));
  await assert.rejects(probe(file(t, 'z.mp4', Buffer.from('PK\x03\x04rest', 'latin1'))), /archives/);
  await assert.rejects(probe(file(t, 'x.svg', '<svg/>')), /SVG/);
  await assert.rejects(probe(file(t, 'x.exe', 'MZ')), code('BAD_MEDIA'));
  assert.equal(sniff(Buffer.from('#EXTM3U\n')), null);
});

test('video facts come from the injected ffprobe, with rotation and no cover art', async (t) => {
  const head = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom0000000000000000')]);
  let seen;
  const ffprobe = async (args) => {
    seen = args;
    return JSON.stringify({format: {duration: '2.5'}, streams: [
      {codec_type: 'video', width: 1920, height: 1080, avg_frame_rate: '30000/1001', side_data_list: [{rotation: -90}]}, {codec_type: 'audio'}]});
  };
  assert.deepEqual(await probe(file(t, 'clip.mp4', head), {ffprobe}), {kind: 'video', width: 1080, height: 1920, duration: 2.5, hasAudio: true, fps: 29.97});
  assert.equal(seen[seen.indexOf('-protocol_whitelist') + 1], 'file');
  await assert.rejects(probe(file(t, 'b.mp4', head), {ffprobe: async () => 'not json'}), code('BAD_MEDIA'));
  assert.throws(() => readStreams({format: {duration: '1'}, streams: [{codec_type: 'video', disposition: {attached_pic: 1}}]}, 'audio'), code('BAD_MEDIA'));
});

test('lossy WebP dimensions', () => {
  const b = Buffer.alloc(30);
  b.write('RIFF'); b.write('WEBP', 8); b.write('VP8 ', 12); b.writeUInt16LE(320, 26); b.writeUInt16LE(180, 28);
  assert.deepEqual(imageSize(b, 'webp'), {width: 320, height: 180});
});

test('derived-file arguments never target the original', () => {
  for (const build of [proxyArgs, normalizeArgs, extractAudioArgs]) {
    assert.throws(() => build('a.mp4', './a.mp4'), code('BAD_REQUEST'));
    assert.ok(build('a.mp4', 'b.mp4').includes('-n'));
  }
  assert.throws(() => proxyArgs('a.mp4', 'b.mp4', {height: '540;rm'}), code('BAD_REQUEST'));
});

test('subtitles and word timings become one setTranscript operation', () => {
  const [op] = transcriptOps('a-1', '1\n00:00:01,000 --> 00:00:02,500\n<i>Hello</i> there\n\n2\n00:00:02,000 --> 00:00:03,000\nAgain', 'srt');
  assert.deepEqual(op.segments, [{start: 1, end: 2.5, text: 'Hello there'}, {start: 2.5, end: 3, text: 'Again'}]);
  assert.equal(parseTranscript('WEBVTT\n\nNOTE x\n\n00:01.000 --> 00:02.000 align:start\nHi', 'vtt')[0].start, 1);
  const words = parseTranscript(JSON.stringify([{word: 'One.', start: 0, end: 0.4}, {word: 'Two', start: 0.5, end: 0.9}]), 'json');
  assert.equal(words.length, 2);
  assert.throws(() => parseTranscript('[{"word":"x","start":2,"end":1}]', 'json'), code('BAD_TRANSCRIPT'));
});

test('transcription reports unavailable until a local tool is set up', async () => {
  assert.equal((await transcriptionCapabilities()).available, false);
  await assert.rejects(transcribe('a-1', '/nowhere.wav'), code('UNAVAILABLE'));
});
