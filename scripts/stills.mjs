// Saves frames from a video for visual review. Usage: npm run stills -- <video.mp4> <folder> <seconds...>
import {mkdirSync} from 'node:fs';
import {remotion, resolvePath} from './lib/studio.mjs';

const [video, dir, ...times] = process.argv.slice(2);
if (!times.length) throw new Error('Usage: npm run stills -- <video.mp4> <folder> <seconds...>');
mkdirSync(resolvePath(dir), {recursive: true});
for (const t of times) remotion(['ffmpeg', '-v', 'error', '-y', '-ss', t, '-i', resolvePath(video), '-frames:v', '1', `${resolvePath(dir)}/t${t}.png`]);
