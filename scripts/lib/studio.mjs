// Small helpers shared by the scripts. Paths are relative to the repository root on every OS.
import {execFileSync, spawnSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {resolvePath, root} from './workspace.mjs';

export {outputDir, publicDir, resolvePath, root, ws} from './workspace.mjs';
export const at = (p) => path.resolve(root, p);
export const readJson = (p) => JSON.parse(readFileSync(path.resolve(root, p), 'utf8'));
export const config = () => readJson('config/studio.json');

// The Remotion command line, started with Node directly so it also works on Windows.
const cli = () => path.join(path.dirname(createRequire(import.meta.url).resolve('@remotion/cli/package.json')), 'remotion-cli.js');
export const remotion = (args, options = {stdio: 'inherit'}) => execFileSync(process.execPath, [cli(), ...args], {cwd: root, ...options});
export const remotionResult = (args) => spawnSync(process.execPath, [cli(), ...args], {cwd: root, encoding: 'utf8', maxBuffer: 1 << 26});
/** The bundled FFmpeg is a subcommand of the Remotion command line: `args` are FFmpeg's own, without the program name. */
export const ffmpegResult = (args, run = remotionResult) => run(['ffmpeg', ...args]);
export const node = (args) => execFileSync(process.execPath, args, {cwd: root, stdio: 'inherit'});

// An episode is a folder holding project.json and episode.json.
export const loadEpisode = (folder) => {
  if (!folder) throw new Error('Give the episode folder, e.g. episodes/my-video or examples/solar-system');
  const dir = resolvePath(folder);
  for (const file of ['project.json', 'episode.json']) if (!existsSync(path.join(dir, file))) throw new Error(`${folder} has no ${file}`);
  const project = readJson(path.join(dir, 'project.json'));
  const spec = readJson(path.join(dir, 'episode.json'));
  if (!/^[\w-]+$/.test(spec.episode) || !/^[\w-]+$/.test(spec.take)) throw new Error('episode.json needs a simple "episode" and "take" name');
  return {dir, project, spec, specFile: path.join(dir, 'episode.json')};
};

export const platformFormats = {youtube: 'landscape', linkedin: 'portrait'};
export const formatsFor = (project) => [...new Set((project.platforms ?? ['linkedin']).map((p) => platformFormats[p] ?? p))];
