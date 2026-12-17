// One command for a video: narration, sound, render, subtitles, checks, metadata.
// Usage: npm run video -- <episode folder> [format] [--music=off|on|calm|playful]   (default: every format the project needs)
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {metadata} from './lib/creative.mjs';
import {options, prepare} from './lib/prepare.mjs';
import {config, node, outputDir, publicDir, remotion} from './lib/studio.mjs';

const {plain: [folder, only], flags} = options(process.argv.slice(2));
const {spec, resolved, formats, voiceUsed, timeline, specFile, projectFile} = prepare(folder, {only, music: flags.music});
const started = Date.now();
for (const format of formats) {
  const out = path.join(outputDir(spec.episode), `${spec.episode}-${format}`);
  remotion(['render', 'src/index.ts', `Episode-${format}`, `${out}.mp4`, `--props=${specFile}`, `--public-dir=${publicDir()}`, '--log=error']);
  node(['scripts/srt.mjs', specFile, `${out}.srt`]);
  node(['scripts/check.mjs', `${out}.mp4`, projectFile, format]);
  const {width, height} = config().output.formats[format];
  writeFileSync(`${out}.json`, JSON.stringify(metadata(resolved, {format, width, height, fps: config().output.fps, frames: timeline().frames, voiceUsed}), null, 2) + '\n');
  console.log('done:', `${out}.mp4`);
}
writeFileSync(path.join(outputDir(spec.episode), 'timing.json'), JSON.stringify({renderSeconds: Math.round((Date.now() - started) / 1000), formats}) + '\n');
