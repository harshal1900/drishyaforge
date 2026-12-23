// The heavy steps behind render(): Remotion's bundler and browser, the bundled FFmpeg and the local voice.
// Kept apart so tests can replace them and nothing here loads until a render actually runs.
import {spawn} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {root, ws} from '../../scripts/lib/workspace.mjs';
import {evenCanvas} from '../output.mjs';
import {EngineError} from '../schema.mjs';
import {bundleKey, prepareBundle} from './bundle.mjs';

/** Runs a Node program in its own process group, so cancelling also stops whatever it started. */
const run = (args, {signal, env, code = 'FFMPEG_FAILED'} = {}) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(new EngineError('CANCELLED', 'cancelled'));
  const group = process.platform !== 'win32';
  const child = spawn(process.execPath, args, {cwd: root, env: env ?? process.env, detached: group, stdio: ['ignore', 'pipe', 'pipe']});
  let stdout = '', stderr = '';
  const keep = (text, chunk) => (text + chunk).slice(-100_000);
  child.stdout.on('data', (c) => { stdout = keep(stdout, c); });
  child.stderr.on('data', (c) => { stderr = keep(stderr, c); });
  const kill = (how) => { try { if (group) process.kill(-child.pid, how); else child.kill(how); } catch { /* already gone */ } };
  // A process that ignores the polite request is ended.
  let force;
  const stop = () => { kill('SIGTERM'); force = setTimeout(kill, 5000, 'SIGKILL'); };
  signal?.addEventListener('abort', stop, {once: true});
  child.on('error', reject);
  child.on('close', (status) => {
    clearTimeout(force);
    signal?.removeEventListener('abort', stop);
    if (signal?.aborted) reject(new EngineError('CANCELLED', 'cancelled'));
    else if (status === 0) resolve({stdout, stderr});
    else reject(new EngineError(code, stderr.trim().slice(-800) || `exit ${status}`));
  });
});

const tool = (name, args, options) => {
  const cli = path.join(path.dirname(createRequire(import.meta.url).resolve('@remotion/cli/package.json')), 'remotion-cli.js');
  return run([cli, name, ...args], options);
};
export const ffmpeg = (args, options) => tool('ffmpeg', args, options);
/** What a media file holds, as ffprobe's JSON. */
export const ffprobe = async (file, options) => JSON.parse((await tool('ffprobe',
  ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', '-show_chapters', '-count_packets', file], options)).stdout);

/** One browser for a whole job, serving a copy of the kept bundle with this job's files. */
export const createRenderer = async ({publicDir, bundleDir, signal, concurrency, timeoutInMilliseconds}) => {
  const fromCli = createRequire(createRequire(import.meta.url).resolve('@remotion/cli/package.json'));
  const renderer = fromCli('@remotion/renderer');
  const {bundle} = fromCli('@remotion/bundler');
  await prepareBundle({cacheRoot: ws('cache/bundles'), key: bundleKey(), publicDir, dest: bundleDir,
    build: (where) => bundle({entryPoint: path.join(root, 'src/index.ts'), ...where})});
  const serveUrl = bundleDir;
  if (signal.aborted) throw new EngineError('CANCELLED', 'cancelled');
  const browser = await renderer.openBrowser('chrome', {logLevel: 'error'});
  const {cancelSignal, cancel} = renderer.makeCancelSignal();
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await browser.close({silent: true});
  };
  // Cancelling stops the encoder and then the browser, so nothing keeps drawing.
  const stop = () => { cancel(); close().catch(() => {}); };
  signal.addEventListener('abort', stop, {once: true});
  if (signal.aborted) stop();

  const common = {serveUrl, puppeteerInstance: browser, logLevel: 'error', timeoutInMilliseconds};
  const select = (props) => renderer.selectComposition({...common, id: `Timeline-${props.format}`, inputProps: props});
  // The video and its poster are drawn on the same canvas, so their sizes agree at any scale.
  const sized = async (props, scale) => {
    const composition = await select(props);
    return {...composition, ...evenCanvas(composition, scale)};
  };
  return {
    async picture({props, output, scale, crf, onProgress}) {
      await renderer.renderMedia({
        ...common, composition: await sized(props, scale), inputProps: props, outputLocation: output, codec: 'h264', muted: true, scale, crf,
        concurrency: concurrency ?? null, cancelSignal, onProgress: ({progress}) => onProgress?.(progress),
      });
    },
    async audio({props, output}) {
      await renderer.renderMedia({...common, composition: await select(props), inputProps: props, outputLocation: output, codec: 'wav', enforceAudioTrack: true, concurrency: concurrency ?? null, cancelSignal});
    },
    async still({props, frame, output, scale}) {
      await renderer.renderStill({...common, composition: await sized(props, scale), inputProps: props, frame, output, scale, imageFormat: 'png', cancelSignal});
    },
    close: async () => { signal.removeEventListener('abort', stop); await close(); },
  };
};

/**
 * Records narration with tts/narrate.mjs. It reads an episode spec and a project file and writes into
 * <workspace>/cache/public, so it is given a private workspace, which also keeps lines already recorded.
 */
export const synthesize = async ({spec, project, workDir, signal}) => {
  mkdirSync(workDir, {recursive: true});
  const specFile = path.join(workDir, 'episode.json'), projectFile = path.join(workDir, 'project.json');
  writeFileSync(specFile, JSON.stringify(spec, null, 2) + '\n');
  writeFileSync(projectFile, JSON.stringify(project, null, 2) + '\n');
  await run(['tts/narrate.mjs', specFile, projectFile], {signal, code: 'TTS_FAILED', env: {...process.env, DRISHYAFORGE_WORKSPACE: workDir}});
  const dir = path.join(workDir, 'cache/public/episodes', spec.episode, spec.take);
  return {dir, narration: JSON.parse(readFileSync(path.join(dir, 'narration.json'), 'utf8'))};
};
