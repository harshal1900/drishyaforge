// Renders the episode's cover images in every size its platforms need.
// Usage: npm run thumbnails -- <episode folder>   (reads <folder>/thumbnails.json)
import {cpSync, existsSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {config, formatsFor, loadEpisode, outputDir, publicDir, readJson, remotion} from './lib/studio.mjs';

const {dir, project, spec} = loadEpisode(process.argv[2]);
const thumbs = readJson(path.join(dir, 'thumbnails.json'));
const {formats} = config().output;
for (const sub of ['assets', 'captures']) {
  if (existsSync(path.join(dir, sub))) cpSync(path.join(dir, sub), path.join(publicDir(), 'episodes', spec.episode, sub), {recursive: true});
}
const out = path.join(outputDir(spec.episode), 'thumbnails');
mkdirSync(publicDir(), {recursive: true});
mkdirSync(out, {recursive: true});
const props = path.join(out, '.props.json');
const blank = {title: '', name: '', subtitle: '', wall: '', snippet: '', note: '', shot: {file: '', width: 1, height: 1, from: 0, to: 1}};
for (const [id, design] of Object.entries(thumbs.designs)) {
  writeFileSync(props, JSON.stringify({...blank, ...thumbs.shared, ...design}));
  for (const format of formatsFor(project)) {
    const size = formats[format];
    const file = path.join(out, `thumbnail-${id}-${size.width}x${size.height}.png`);
    remotion(['still', 'src/index.ts', `Thumbnail-${format}`, file, `--props=${props}`, `--public-dir=${publicDir()}`, '--log=error']);
    console.log(file);
  }
}
rmSync(props);
