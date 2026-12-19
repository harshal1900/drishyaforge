// Makes a small synthetic episode for acceptance checks: no voice model, no network, nothing downloaded.
// Usage: node scripts/acceptance-fixture.mjs <episode id>      (written to the workspace; refuses to overwrite)
// It has a `media` scene with a cropped patterned picture, a plain picture and a short clip, with provenance records.
import {existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {png} from './lib/png.mjs';
import {remotion, resolvePath} from './lib/studio.mjs';

const id = process.argv[2];
if (!/^[\w-]+$/.test(id ?? '')) throw new Error('Usage: node scripts/acceptance-fixture.mjs <episode id>');
const dir = resolvePath(`episodes/${id}`);
if (existsSync(dir)) throw new Error(`${dir} already exists`);
mkdirSync(path.join(dir, 'assets'), {recursive: true});
const write = (name, data) => writeFileSync(path.join(dir, name), typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 1) + '\n');

write('assets/bg.png', png(640, 360, [30, 70, 140]));
write('assets/quad.png', png(400, 200, (x, y) => (x < 200 ? (y < 100 ? [220, 40, 40] : [40, 60, 220]) : (y < 100 ? [40, 200, 60] : [240, 210, 40]))));
const frames = mkdtempSync(path.join(tmpdir(), 'df-frames-'));
for (let i = 0; i < 90; i++) writeFileSync(path.join(frames, `f${String(i).padStart(3, '0')}.png`), png(320, 180, [i * 2, 255 - i * 2, 120]));
remotion(['ffmpeg', '-v', 'error', '-y', '-framerate', '30', '-i', path.join(frames, 'f%03d.png'), '-pix_fmt', 'yuv420p', path.join(dir, 'assets/clip.mp4')]);
rmSync(frames, {recursive: true, force: true});

const record = (title) => ({title, author: 'DrishyaForge acceptance fixture', source: 'generated locally by scripts/acceptance-fixture.mjs', license: 'CC0-1.0', origin: 'generated'});
write('assets/provenance.json', {files: {'assets/bg.png': record('solid fill'), 'assets/quad.png': record('four-colour pattern'), 'assets/clip.mp4': record('colour ramp')}});
write('project.json', {title: 'Acceptance fixture', subject: 'synthetic media check', audience: 'engineers', language: 'en', duration: {targetSeconds: 14}, platforms: ['youtube', 'linkedin'], voice: {engine: 'none'}});
write('sources.json', {sources: [{title: 'Synthetic fixture', publisher: 'Generated locally', url: 'https://example.com/', accessed: '2026-12-19', claims: ['Test fixture only; makes no factual claims']}]});
const L = (file, width, height, extra = {}) => ({file: `episodes/${id}/assets/${file}`, width, height, ...extra});
write('episode.json', {episode: id, take: 'v1', scenes: [{id: 'media', template: 'story', badge: 'Synthetic test', say: ['First the whole picture sits on the stage with a clip beside it.', 'Then the camera moves in on the cropped picture.', 'Finally it pulls back out to the full frame again.'], props: {beats: [{at: [0, 0], heading: 'Synthetic **media**', view: 'media',
  layers: [L('bg.png', 640, 360, {fit: 'cover'}),
    L('quad.png', 400, 200, {box: {x: 0.05, y: 0.1, w: 0.4, h: 0.8}, crop: {x: 0.5, y: 0, w: 0.5, h: 1}, portrait: {box: {x: 0.1, y: 0.05, w: 0.8, h: 0.4}, crop: {x: 0, y: 0, w: 0.5, h: 1}}}),
    L('clip.mp4', 320, 180, {kind: 'video', box: {x: 0.55, y: 0.1, w: 0.4, h: 0.8}, at: [0, 0.1], portrait: {box: {x: 0.1, y: 0.55, w: 0.8, h: 0.4}}})],
  camera: [{at: [0, 0]}, {at: [1, 0.1], box: {x: 0.05, y: 0.1, w: 0.4, h: 0.8}}, {at: [2, 0.1]}]}]}}]});
console.log(`fixture written: ${dir}`);
