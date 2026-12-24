// Writes the subtitle file (.srt) that matches the video.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname} from 'node:path';
import {at, publicDir} from './lib/studio.mjs';
import {source} from '../engine/ts.mjs';

const {buildTimeline} = await source('studio/timeline.ts');

const [specFile, outFile] = process.argv.slice(2);
const read = (p) => JSON.parse(readFileSync(at(p), 'utf8'));
const spec = read(specFile);
const config = read('config/studio.json');
const fps = config.output.fps;
const {scenes} = buildTimeline(spec, read(`${publicDir()}/episodes/${spec.episode}/${spec.take}/narration.json`), fps, {...config.animation, ...spec.video?.pacing});
const stamp = (s) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace('.', ',');
const cues = scenes.flatMap((scene) =>
  scene.lines.flatMap((line, n) => line.cues.map((c) => ({text: (spec.video?.captions.speakerNames && spec.cast?.[scene.dialogue?.[n]?.who]?.name ? `${spec.cast[scene.dialogue[n].who].name}: ` : '') + c.text, start: (scene.from + line.at) / fps + c.start, end: (scene.from + line.at) / fps + c.end}))),
);
mkdirSync(dirname(outFile), {recursive: true});
writeFileSync(outFile, cues.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(Math.min(c.end, cues[i + 1]?.start ?? c.end))}\n${c.text}\n`).join('\n'));
console.log('subtitles:', outFile, `(${cues.length} cues)`);
