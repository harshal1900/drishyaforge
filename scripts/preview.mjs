// Look before rendering. Usage:
//   npm run preview -- <episode folder> [format]               contact sheet: one frame per spoken line
//   npm run preview -- <episode folder> [format] --scene=<id>  half-size video of one scene
// Both accept --music=… like `npm run video`.
import {mkdirSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {options, prepare} from './lib/prepare.mjs';
import {at, config, outputDir, publicDir} from './lib/studio.mjs';

const {plain: [folder, only], flags} = options(process.argv.slice(2));
const {spec, formats, timeline, specFile} = prepare(folder, {only, music: flags.music});
const format = formats[0];
// The renderer comes with the Remotion command line, so nothing extra is installed.
const fromCli = createRequire(createRequire(import.meta.url).resolve('@remotion/cli/package.json'));
const {bundle} = fromCli('@remotion/bundler');
const {renderMedia, renderStill, selectComposition} = fromCli('@remotion/renderer');

const serveUrl = await bundle({entryPoint: at('src/index.ts'), publicDir: publicDir()});
const inputProps = JSON.parse(readFileSync(specFile, 'utf8'));
const composition = await selectComposition({serveUrl, id: `Episode-${format}`, inputProps});
const {scenes} = timeline();
const out = path.join(outputDir(spec.episode), 'preview');
mkdirSync(out, {recursive: true});

if (flags.scene) {
  const scene = scenes.find((s) => s.id === flags.scene);
  if (!scene) throw new Error(`No scene "${flags.scene}" (${scenes.map((s) => s.id).join(', ')})`);
  const file = path.join(out, `${spec.episode}-${format}-${scene.id}.mp4`);
  await renderMedia({serveUrl, composition, inputProps, codec: 'h264', scale: 0.5, frameRange: [scene.from, scene.from + scene.length - 1], outputLocation: file, logLevel: 'error'});
  console.log('preview:', file);
} else {
  const {fps} = config().output;
  const moments = scenes.flatMap((s) => (s.lines.length ? s.lines.map((l, i) => [s.from + l.at + Math.round(l.frames * 0.55), `${s.id} ${i + 1}`]) : [[s.from + Math.round(s.length / 2), s.id]]));
  const images = [];
  for (const [frame, label] of moments) {
    const {buffer} = await renderStill({serveUrl, composition, inputProps, frame, scale: 0.3, imageFormat: 'jpeg', logLevel: 'error'});
    images.push({src: `data:image/jpeg;base64,${buffer.toString('base64')}`, label: `${label} · ${(frame / fps).toFixed(1)} s`});
  }
  const sheet = {images, width: Math.round(composition.width * 0.3), height: Math.round(composition.height * 0.3)};
  const file = path.join(out, `contact-${format}.png`);
  await renderStill({serveUrl, composition: await selectComposition({serveUrl, id: 'ContactSheet', inputProps: sheet}), inputProps: sheet, output: file, logLevel: 'error'});
  console.log('contact sheet:', file);
}
