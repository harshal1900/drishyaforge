// Renders an episode one scene at a time, keeping finished scenes, then joins them without re-encoding the picture.
// Usage: node scripts/chunks.mjs <episode folder> [format] [--prepare] [--music=…]
// Without a format every format of the episode is made, as `npm run video` does.
// Run it again after a stop or an edit: only scenes whose inputs changed are rendered. The sound is mixed straight from its files.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {mediaByScene} from '../engine/render/cache.mjs';
import {mix} from './lib/mix.mjs';
import {options, prepare} from './lib/prepare.mjs';
import {at, config, node, outputDir, publicDir, readJson, remotion} from './lib/studio.mjs';

const {plain: [folder, only], flags} = options(process.argv.slice(2));
const clock = () => Date.now();
const seconds = (from) => +((clock() - from) / 1000).toFixed(1);
let mark = clock();
const {spec, formats, timeline, specFile, voiceUsed} = prepare(folder, {only, music: flags.music});
const times = {prepare: seconds(mark)};
if ('prepare' in flags) process.exit(0);
const input = readJson(specFile);
const narration = readJson(path.join(publicDir(), 'episodes', spec.episode, spec.take, 'narration.json'));

const files = (p) => (!existsSync(p) ? [] : statSync(p).isDirectory() ? readdirSync(p).sort().flatMap((f) => files(path.join(p, f))) : [p]);
const hashOf = (paths, extra, from = at('.')) => {
  const h = createHash('sha256').update(JSON.stringify(extra));
  for (const f of paths.flatMap(files)) h.update(path.relative(from, f)).update(readFileSync(f));
  return h.digest('hex').slice(0, 16);
};
// Anything that can change every picture: the episode engine, its settings and versions. src/timeline draws
// project documents, never episodes, so it is left out.
const media = ['assets', 'captures'].map((sub) => path.join(publicDir(), 'episodes', spec.episode, sub));
const timelineOnly = at('src/timeline') + path.sep;
const engine = hashOf([...files(at('src')).filter((f) => !f.startsWith(timelineOnly)), at('config'), at('package-lock.json')], []);
// Each scene also depends on the episode media it shows, and only on that.
const relative = (f) => path.relative(publicDir(), f).split(path.sep).join('/');
const sceneMedia = mediaByScene(input.scenes, media.flatMap(files).map(relative));

const out = path.join(outputDir(spec.episode), 'chunks');
mkdirSync(out, {recursive: true});
const fromCli = createRequire(createRequire(import.meta.url).resolve('@remotion/cli/package.json'));
let renderer, serveUrl, browser;
// The bundle and one browser are started for the first scene that needs them, then shared.
const render = async (format, props, file) => {
  if (!renderer) {
    renderer = fromCli('@remotion/renderer');
    serveUrl = await fromCli('@remotion/bundler').bundle({entryPoint: at('src/index.ts'), publicDir: publicDir()});
    browser = await renderer.openBrowser('chrome', {logLevel: 'error'});
  }
  const composition = await renderer.selectComposition({serveUrl, id: `Episode-${format}`, inputProps: props, puppeteerInstance: browser});
  // Written under another name first, so a stopped run never leaves a half file that looks finished.
  const partial = file.replace(/(\.\w+)$/, '.partial$1');
  await renderer.renderMedia({serveUrl, composition, inputProps: props, outputLocation: partial, logLevel: 'error', puppeteerInstance: browser, codec: 'h264', muted: true});
  renameSync(partial, file);
};

const rendered = [];
mark = clock();
for (const format of formats) {
  const scenes = [];
  for (const [i, scene] of input.scenes.entries()) {
    const part = {first: i === 0, last: i === input.scenes.length - 1};
    const props = {...input, scenes: [scene], part};
    const key = hashOf(sceneMedia[i].map((f) => path.join(publicDir(), f)), [engine, format, props, narration.scenes[scene.id] ?? []], publicDir());
    const file = path.join(out, `${key}.mp4`);
    const reused = existsSync(file);
    const from = clock();
    if (!reused) await render(format, props, file);
    scenes.push({id: scene.id, key, file, reused, renderSeconds: reused ? 0 : seconds(from)});
    console.log(reused ? 'reused  ' : 'rendered', format, scene.id);
  }
  rendered.push({format, scenes});
}
times.scenes = seconds(mark);

await browser?.close({silent: true});

// The sound is the same in every shape.
mark = clock();
const sound = path.join(out, 'sound.wav');
mix(input, timeline().scenes, timeline().frames, sound);
times.sound = seconds(mark);

mark = clock();
const joined = rendered.map(({format, scenes}) => {
  const list = path.join(out, `list-${format}.txt`);
  writeFileSync(list, scenes.map((s) => `file '${s.file.replaceAll('\\', '/').replaceAll("'", "'\\''")}'\n`).join(''));
  const video = path.join(outputDir(spec.episode), `${spec.episode}-${format}-joined.mp4`);
  remotion(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', sound, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', video]);
  node(['scripts/srt.mjs', specFile, video.replace(/mp4$/, 'srt')]);
  return {format, scenes, video};
});
times.assemble = seconds(mark);

const {fps} = config().output;
// state.json describes the first format, as before; state-<format>.json is written for each.
for (const [i, {format, scenes, video}] of joined.entries()) {
  const state = {episode: spec.episode, format, voice: voiceUsed, frames: timeline().scenes.map((s) => s.length), seconds: timeline().frames / fps, times, scenes: scenes.map(({file, ...s}) => s)};
  const text = JSON.stringify(state, null, 2) + '\n';
  writeFileSync(path.join(out, `state-${format}.json`), text);
  if (i === 0) writeFileSync(path.join(out, 'state.json'), text);
  console.log(`joined: ${video} (${scenes.filter((s) => s.reused).length} of ${scenes.length} scenes reused)`, JSON.stringify(times));
}
