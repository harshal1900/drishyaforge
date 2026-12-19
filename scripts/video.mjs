// One command for a video: narration, sound, render, subtitles, checks, metadata. Also records a job: npm run jobs.
// Usage: npm run video -- <episode folder> [format] [--music=off|on|calm|playful]   (default: every format the project needs)
import {options} from './lib/prepare.mjs';
import {renderEpisode} from './lib/render.mjs';

const {plain: [folder, only], flags} = options(process.argv.slice(2));
let current;
// Ctrl-C or a stop request leaves a record that says "cancelled", not one that looks busy forever.
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { current?.cancel(); process.exit(signal === 'SIGINT' ? 130 : 143); });
renderEpisode(folder, {only, music: flags.music, onJob: (job) => { current = job; }});
