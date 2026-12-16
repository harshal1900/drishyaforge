// One command for a video: narration, sound, render, subtitles, checks.
// Usage: npm run video -- <episode folder> [portrait|landscape]  (default: every format the project's platforms need)
import {cpSync, existsSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {at, config, formatsFor, loadEpisode, node, remotion} from './lib/studio.mjs';

const [folder, only] = process.argv.slice(2);
const {dir, project, spec, specFile} = loadEpisode(folder);
const formats = only ? [only] : formatsFor(project);
for (const f of formats) if (!config().output.formats[f]) throw new Error(`Unknown format "${f}"`);

// Pictures and captured screens live with the episode; the renderer reads them from public/.
for (const sub of ['assets', 'captures']) {
  if (existsSync(path.join(dir, sub))) cpSync(path.join(dir, sub), at(`public/episodes/${spec.episode}/${sub}`), {recursive: true});
}
node(['tts/narrate.mjs', specFile, path.join(dir, 'project.json')]);
node(['scripts/sound.mjs']);
const started = Date.now();
for (const format of formats) {
  const out = path.join(dir, 'out', `${spec.episode}-${format}`);
  remotion(['render', 'src/index.ts', `Episode-${format}`, `${out}.mp4`, `--props=${specFile}`, '--log=error']);
  node(['scripts/srt.mjs', specFile, `${out}.srt`]);
  node(['scripts/check.mjs', `${out}.mp4`, path.join(dir, 'project.json'), format]);
  console.log('done:', `${out}.mp4`);
}
writeFileSync(path.join(dir, 'out', 'timing.json'), JSON.stringify({renderSeconds: Math.round((Date.now() - started) / 1000), formats}) + '\n');
