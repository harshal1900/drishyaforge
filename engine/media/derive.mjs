// Derived working media from an imported asset: cleaned-up sound, a constant-rate copy, the sound of a clip, a copy
// graded through a LUT, a stabilised copy, or a small editing proxy. Originals are never changed. A derived asset carries the source's rights record and enters
// the project like any import, so it gets its own revision; a proxy is only a preview file.
import {randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {cleanupFilter, derivedAudioArgs} from '../audio/filters.mjs';
import {parseLicense} from '../assets/rights.mjs';
import {EngineError} from '../schema.mjs';
import {TAG} from '../owner.mjs';
import {watch} from '../quota.mjs';
import {lutArgs, lutSettings, parseCube, writeCube} from './lut.mjs';
import {fullFfmpeg, userFfmpeg} from './system-ffmpeg.mjs';
import {extractAudioArgs, normalizeArgs, proxyArgs} from './transform.mjs';
import {stabiliseArgs, VIDSTAB_FILTERS} from './vidstab.mjs';
import {sourcePath} from '../render/preflight.mjs';

export const DERIVATIONS = ['cleanup', 'normalize', 'extract-audio', 'proxy', 'lut', 'stabilize'];
const bad = (message) => new EngineError('BAD_REQUEST', message);
let running = false;

export const proxyPath = (projectDir, asset) => path.join(projectDir, 'proxies', `${asset.id}.mp4`);

/**
 * `run(args, {signal})` runs FFmpeg (default: the bundled one); `filters` lists what that FFmpeg has. `reserve(folder)`
 * holds quota room for what is written there (quota.mjs); the run is stopped when it outgrows it.
 */
export const derive = async ({projectDir, asset, type, options = {}, run, filters, fullTool, env, signal, maxBytes = 4 * 1024 ** 3, importFile, reserve}) => {
  if (!DERIVATIONS.includes(type)) throw bad(`type must be one of: ${DERIVATIONS.join(', ')}`);
  const video = asset.kind === 'video';
  if (type === 'lut') {
    if (!['video', 'image'].includes(asset.kind)) throw bad('"lut" needs a video or image asset');
  } else if (type === 'normalize' || type === 'proxy' || type === 'stabilize') {
    if (!video) throw bad(`"${type}" needs a video asset`);
  } else if (!['audio', 'video'].includes(asset.kind) || asset.hasAudio === false) throw bad(`asset "${asset.id}" has no sound`);
  if (['cleanup', 'lut', 'stabilize'].includes(type) && parseLicense(asset.rights)?.id.includes('ND')) throw new EngineError('RIGHTS_REFUSED', 'this licence does not allow changed versions');
  const source = sourcePath(projectDir, asset);
  const audio = type === 'cleanup' || type === 'extract-audio';
  // Building the arguments first means a refused request never starts anything.
  const stem = String(asset.name ?? asset.id).replace(/\.[^.]*$/, '').slice(0, 80);
  const folder = path.join(projectDir, 'cache', `derive-${TAG}-${randomBytes(6).toString('hex')}`);
  const output = path.join(folder, `${stem}-${{cleanup: 'cleaned', normalize: 'normalized', 'extract-audio': 'sound', proxy: 'proxy', lut: 'graded', stabilize: 'stabilised'}[type]}.${audio ? 'wav' : type === 'lut' && !video ? 'png' : 'mp4'}`);
  // The LUT is parsed here and written out again, and needs a filter the bundled ffmpeg does not have.
  const parsed = type === 'lut' ? parseCube(options.cube) : undefined;
  const settings = parsed && lutSettings(parsed, options);
  let tool = parsed ? await fullFfmpeg(settings.needs, {given: fullTool, env, encoders: video ? ['libx264'] : []}) : undefined;
  const cube = parsed && writeCube(parsed);
  const cubeFile = path.join(folder, 'look.cube');
  const passes = type === 'stabilize' ? stabiliseArgs(source, output, path.join(folder, 'camera.trf'), options) : undefined;
  if (passes) tool = await fullFfmpeg(VIDSTAB_FILTERS, {given: fullTool, env, encoders: ['libx264']});
  let filter;
  if (type === 'cleanup') {
    try {
      filter = cleanupFilter(options, {filters});
    } catch (error) {
      // The bundled ffmpeg cannot do this: the person's own is used when it can, and otherwise it is refused.
      if (error.code !== 'UNSUPPORTED') throw error;
      tool = fullTool ?? await userFfmpeg({env});
      if (!tool) throw error;
      filter = cleanupFilter(options, {filters: tool.filters});
    }
  }
  const args = passes ? passes.at(-1) : parsed ? lutArgs(source, output, cubeFile, {video, settings}) : type === 'cleanup' ? derivedAudioArgs(source, output, filter)
    : type === 'extract-audio' ? extractAudioArgs(source, output)
      : (type === 'proxy' ? proxyArgs : normalizeArgs)(source, output, {height: options.height, fps: options.fps});
  if (running) throw new EngineError('BUSY', 'other media is being prepared; try again shortly');
  running = true;
  let hold;
  try {
    // Refuses before anything runs when the quota is already full.
    hold = reserve?.(folder);
    mkdirSync(folder, {recursive: true});
    if (cube) writeFileSync(cubeFile, cube);
    const full = new AbortController();
    const unwatch = hold ? watch(hold, (error) => full.abort(error)) : () => {};
    try {
      for (const step of passes ?? [args]) {
        await (tool?.run ?? run ?? (await import('../render/heavy.mjs')).ffmpeg)(step, {signal: signal ? AbortSignal.any([signal, full.signal]) : full.signal});
      }
    } catch (error) {
      throw full.signal.aborted ? full.signal.reason : error;
    } finally {
      unwatch();
    }
    if (!existsSync(output) || !statSync(output).size) throw new EngineError('BAD_MEDIA', 'nothing was written');
    if (statSync(output).size > maxBytes || full.signal.aborted || (hold && !hold.ensure(0))) throw new EngineError('QUOTA_EXCEEDED', 'the derived file is larger than the space allowed');
    hold?.settle();
    if (type === 'proxy') {
      const target = proxyPath(projectDir, asset);
      mkdirSync(path.dirname(target), {recursive: true});
      renameSync(output, target);
      return {type, assetId: asset.id, bytes: statSync(target).size};
    }
    const {aiGenerated, ...rights} = asset.rights ?? {status: 'unverified'};
    const made = await importFile(output, {rights: {...rights, ...(aiGenerated === undefined ? {} : {aiGenerated}), derivedFrom: asset.id}, origin: asset.origin});
    return {type, assetId: asset.id, asset: made.asset, reused: made.reused};
  } finally {
    running = false;
    rmSync(folder, {recursive: true, force: true});
    hold?.release();
  }
};
