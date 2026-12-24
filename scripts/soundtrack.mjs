// Gives a rendered episode video its sound, from the engine's one mixer: `npm run video` draws the picture muted.
// Usage: node scripts/soundtrack.mjs <resolved episode spec> <video>
import {renameSync, rmSync} from 'node:fs';
import path from 'node:path';
import {mix} from './lib/mix.mjs';
import {config, publicDir, readJson, remotion} from './lib/studio.mjs';
import {source} from '../engine/ts.mjs';

const {buildTimeline} = await source('studio/timeline.ts');

const [specFile, video] = process.argv.slice(2);
const spec = readJson(specFile);
const narration = readJson(path.join(publicDir(), 'episodes', spec.episode, spec.take, 'narration.json'));
const {scenes, frames} = buildTimeline(spec, narration, config().output.fps, {...config().animation, ...spec.video?.pacing});
const sound = `${video}.sound.wav`, joined = `${video}.partial.mp4`;
try {
  mix(spec, scenes, frames, sound);
  remotion(['ffmpeg', '-v', 'error', '-y', '-i', video, '-i', sound, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', joined]);
  renameSync(joined, video);
} finally {
  rmSync(sound, {force: true});
  rmSync(joined, {force: true});
}
