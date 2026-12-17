// Renders an episode one scene at a time, keeping finished scenes, then joins them without re-encoding the picture.
// Usage: node scripts/chunks.mjs <episode folder> [format] [--prepare] [--music=…]
// Run it again after a stop or an edit: only scenes whose inputs changed are rendered. Sound is made in one pass.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {options, prepare} from './lib/prepare.mjs';
import {at, config, node, readJson, remotion} from './lib/studio.mjs';

const {plain: [folder, only], flags} = options(process.argv.slice(2));
const clock = () => Date.now();
const seconds = (from) => +((clock() - from) / 1000).toFixed(1);
let mark = clock();
const {dir, spec, formats, timeline, specFile, voiceUsed} = prepare(folder, {only, music: flags.music});
const times = {prepare: seconds(mark)};
if ('prepare' in flags) process.exit(0);
const format = formats[0];
const input = readJson(specFile);
const narration = readJson(at(`public/episodes/${spec.episode}/${spec.take}/narration.json`));

const files = (p) => (!existsSync(p) ? [] : statSync(p).isDirectory() ? readdirSync(p).sort().flatMap((f) => files(path.join(p, f))) : [p]);
const hashOf = (paths, extra) => {
  const h = createHash('sha256').update(JSON.stringify(extra));
  for (const f of paths.flatMap(files)) h.update(path.relative(at('.'), f)).update(readFileSync(f));
  return h.digest('hex').slice(0, 16);
};
// Anything that can change a picture: the engine, its settings and versions, and the episode's own media.
const engine = hashOf([at('src'), at('config'), at('package-lock.json'), at(`public/episodes/${spec.episode}/assets`), at(`public/episodes/${spec.episode}/captures`)], format);

const out = path.join(dir, 'out', 'chunks');
mkdirSync(out, {recursive: true});
const fromCli = createRequire(createRequire(import.meta.url).resolve('@remotion/cli/package.json'));
let renderer, serveUrl;
const render = async (props, file, more) => {
  if (!renderer) {
    renderer = fromCli('@remotion/renderer');
    serveUrl = await fromCli('@remotion/bundler').bundle({entryPoint: at('src/index.ts'), publicDir: at('public')});
  }
  const composition = await renderer.selectComposition({serveUrl, id: `Episode-${format}`, inputProps: props});
  // Written under another name first, so a stopped run never leaves a half file that looks finished.
  const partial = file.replace(/(\.\w+)$/, '.partial$1');
  await renderer.renderMedia({serveUrl, composition, inputProps: props, outputLocation: partial, logLevel: 'error', ...more});
  renameSync(partial, file);
};

mark = clock();
const scenes = [];
for (const [i, scene] of input.scenes.entries()) {
  const part = {first: i === 0, last: i === input.scenes.length - 1};
  const props = {...input, scenes: [scene], part};
  const key = hashOf([], [engine, props, narration.scenes[scene.id] ?? []]);
  const file = path.join(out, `${key}.mp4`);
  const reused = existsSync(file);
  const from = clock();
  if (!reused) await render(props, file, {codec: 'h264', muted: true});
  scenes.push({id: scene.id, key, file, reused, renderSeconds: reused ? 0 : seconds(from)});
  console.log(reused ? 'reused  ' : 'rendered', scene.id);
}
times.scenes = seconds(mark);

mark = clock();
const sound = path.join(out, `sound-${hashOf([at('public/shared/audio')], [engine, input, narration])}.wav`);
const soundReused = existsSync(sound);
if (!soundReused) await render(input, sound, {codec: 'wav'});
times.sound = seconds(mark);

mark = clock();
const list = path.join(out, 'list.txt');
writeFileSync(list, scenes.map((s) => `file '${s.file.replaceAll('\\', '/').replaceAll("'", "'\\''")}'\n`).join(''));
const video = path.join(dir, 'out', `${spec.episode}-${format}-joined.mp4`);
remotion(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', sound, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', video]);
node(['scripts/srt.mjs', specFile, video.replace(/mp4$/, 'srt')]);
times.assemble = seconds(mark);

const {fps} = config().output;
const state = {episode: spec.episode, format, voice: voiceUsed, frames: timeline().scenes.map((s) => s.length), seconds: timeline().frames / fps, times, soundReused, scenes: scenes.map(({file, ...s}) => s)};
writeFileSync(path.join(out, 'state.json'), JSON.stringify(state, null, 2) + '\n');
console.log(`joined: ${video} (${scenes.filter((s) => s.reused).length} of ${scenes.length} scenes reused)`, JSON.stringify(times));
