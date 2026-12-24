// Renders the episode's cover images in every size it is made in.
// Usage: npm run thumbnails -- <episode folder>   (reads <folder>/thumbnails.json)
import {cpSync, existsSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {resolve} from './lib/creative.mjs';
import {config, loadEpisode, outputDir, publicDir, readJson, remotion} from './lib/studio.mjs';

/** `deps.remotion` replaces the renderer in tests. */
export const thumbnails = (folder, deps = {}) => {
  const run = deps.remotion ?? remotion;
  const {dir, project, spec} = loadEpisode(folder);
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
  const wanted = resolve({project, spec}).formats;
  for (const [id, design] of Object.entries(thumbs.designs)) {
    writeFileSync(props, JSON.stringify({...blank, ...thumbs.shared, ...design}));
    for (const format of wanted) {
      const size = formats[format];
      if (!size) throw new Error(`Unknown format "${format}"`);
      const file = path.join(out, `thumbnail-${id}-${size.width}x${size.height}.png`);
      run(['still', 'src/index.ts', `Thumbnail-${format}`, file, `--props=${props}`, `--public-dir=${publicDir()}`, '--log=error']);
      console.log(file);
    }
  }
  rmSync(props, {force: true});
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) thumbnails(process.argv[2]);
