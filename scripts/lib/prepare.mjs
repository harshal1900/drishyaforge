// Everything needed before rendering: resolve the profile, copy pictures, record narration and make sounds.
import {cpSync, existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {resolve, writeResolved} from './creative.mjs';
import {config, loadEpisode, node, publicDir, readJson} from './studio.mjs';
import {source} from '../../engine/ts.mjs';

const {sceneProblems} = await source('registry.ts');
const {buildTimeline} = await source('studio/timeline.ts');

export const prepare = (folder, {only, music} = {}) => {
  const episode = loadEpisode(folder);
  const {dir, spec} = episode;
  const resolved = resolve(episode, {music});
  const formats = only ? [only] : resolved.formats;
  for (const f of formats) if (!config().output.formats[f]) throw new Error(`Unknown format "${f}"`);
  const problems = [...new Set([...resolved.problems, ...(resolved.plain ? [] : sceneProblems((spec.scenes ?? []).map((s) => s.template), formats))])];
  if (problems.length) throw new Error(problems.join('\n'));
  const files = resolved.plain ? {specFile: episode.specFile, projectFile: path.join(dir, 'project.json')} : writeResolved(resolved);

  // Pictures, sounds of your own and captured screens live with the episode; the renderer reads them from the workspace cache.
  for (const sub of ['assets', 'captures']) {
    if (existsSync(path.join(dir, sub))) cpSync(path.join(dir, sub), path.join(publicDir(), 'episodes', spec.episode, sub), {recursive: true});
  }
  const track = resolved.video?.audio.music;
  if (track?.enabled && track.track.startsWith('file:') && !existsSync(path.join(dir, track.track.slice(5)))) throw new Error(`Music file not found: ${track.track.slice(5)}`);
  node(['tts/narrate.mjs', files.specFile, files.projectFile]);
  node(['scripts/sound.mjs']);

  const voiceUsed = resolved.project.voice?.engine ?? readJson('config/voice.json').engine;
  const timeline = () => {
    const narration = JSON.parse(readFileSync(path.join(publicDir(), 'episodes', spec.episode, spec.take, 'narration.json'), 'utf8'));
    return buildTimeline(resolved.spec, narration, config().output.fps, {...config().animation, ...resolved.video?.pacing});
  };
  return {...episode, resolved, formats, voiceUsed, timeline, ...files};
};

/** `--music=calm` and the like, apart from the plain arguments. */
export const options = (argv) => ({
  plain: argv.filter((a) => !a.startsWith('--')),
  flags: Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('='))),
});
