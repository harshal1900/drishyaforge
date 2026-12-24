// The render entry point, callable from the command line today and from a UI or MCP server later.
// It does what `npm run video` always did and also keeps a job record (scripts/lib/jobs.mjs).
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {metadata} from './creative.mjs';
import {startJob} from './jobs.mjs';
import {prepare} from './prepare.mjs';
import {config, loadEpisode, node, outputDir, publicDir, remotion} from './studio.mjs';

const real = {prepare, remotion, node, metadata, config, publicDir, outputDir, loadEpisode};

/**
 * Renders every format an episode needs. Returns the finished job record.
 * `deps` replaces the heavy steps in tests. A failure marks the job failed and is thrown again, as before.
 */
export const renderEpisode = (folder, {only, music, onJob} = {}, deps = {}) => {
  const d = {...real, ...deps};
  const {dir, spec} = d.loadEpisode(folder); // a wrong folder fails here, before any job exists
  const job = startJob({
    episode: spec.episode, take: spec.take, formats: only ? [only] : [], options: {only, music},
    inputs: ['project.json', 'episode.json', 'assets/provenance.json'].map((f) => path.join(dir, f)),
    engine: {version: '0.1.0-alpha'},
  });
  onJob?.(job);
  try {
    job.state('preparing', {step: 'prepare'});
    const {resolved, formats, voiceUsed, timeline, specFile, projectFile} = d.prepare(folder, {only, music});
    const started = Date.now();
    formats.forEach((format, i) => {
      const base = path.join(d.outputDir(spec.episode), `${spec.episode}-${format}`);
      const at = (step, state) => job.state(state, {format, formatIndex: i + 1, formatCount: formats.length, step});
      at('render', 'rendering');
      d.remotion(['render', 'src/index.ts', `Episode-${format}`, `${base}.mp4`, `--props=${specFile}`, `--public-dir=${d.publicDir()}`, '--muted', '--log=error']);
      // The composition draws the picture; the sound is mixed by the engine's one mixer and joined to it.
      at('sound', 'rendering');
      d.node(['scripts/soundtrack.mjs', specFile, `${base}.mp4`]);
      job.artifact('video', `${base}.mp4`, format);
      at('subtitles', 'rendering');
      d.node(['scripts/srt.mjs', specFile, `${base}.srt`]);
      job.artifact('subtitles', `${base}.srt`, format);
      at('check', 'checking');
      d.node(['scripts/check.mjs', `${base}.mp4`, projectFile, format]);
      const {width, height} = d.config().output.formats[format];
      writeFileSync(`${base}.json`, JSON.stringify(d.metadata(resolved, {format, width, height, fps: d.config().output.fps, frames: timeline().frames, voiceUsed}), null, 2) + '\n');
      job.artifact('metadata', `${base}.json`, format);
      console.log('done:', `${base}.mp4`);
    });
    const timing = path.join(d.outputDir(spec.episode), 'timing.json');
    writeFileSync(timing, JSON.stringify({renderSeconds: Math.round((Date.now() - started) / 1000), formats}) + '\n');
    job.artifact('timing', timing);
    job.done();
    return job.job();
  } catch (error) {
    // A child stopped by Ctrl-C or a stop request is a cancellation, not a failure.
    if (error?.signal === 'SIGINT' || error?.signal === 'SIGTERM') job.cancel(); else job.fail(error);
    throw error;
  }
};
