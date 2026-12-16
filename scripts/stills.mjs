// Saves frames from a video for visual review. Usage: npm run stills -- <video.mp4> <folder> <seconds...>
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {remotion} from './lib/studio.mjs';

const [video, dir, ...times] = process.argv.slice(2);
if (!times.length) throw new Error('Usage: npm run stills -- <video.mp4> <folder> <seconds...>');
mkdirSync(dir, {recursive: true});
for (const t of times) remotion(['ffmpeg', '-v', 'error', '-y', '-ss', t, '-i', path.resolve(video), '-frames:v', '1', path.resolve(dir, `t${t}.png`)]);
