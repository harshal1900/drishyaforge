// Technical checks on a finished render, tied to the exact document and files they looked at. A check that could
// not run is reported as such and never counts as a pass; watching and listening remain the person's job.
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {hashFile} from '../store.mjs';
import {measureArgs, parseLoudness} from './audio.mjs';

export const silenceArgs = (file) => ['-hide_banner', '-i', file, '-af', 'silencedetect=noise=-50dB:d=5', '-f', 'null', '-'];
export const parseSilence = (log) => [...log.matchAll(/silence_duration: ([\d.]+)/g)].map((m) => Number(m[1]));

const ratio = (text) => { const [a, b = 1] = String(text ?? '').split('/').map(Number); return a / b; };
const seconds = (stamp) => stamp.split(/[:,.]/).map(Number).reduce((sum, part, i) => sum + part * [3600, 60, 1, 0.001][i], 0);
export const parseSrt = (text) => [...text.matchAll(/(\d+:\d\d:\d\d[,.]\d{3}) --> (\d+:\d\d:\d\d[,.]\d{3})/g)].map((m) => ({start: seconds(m[1]), end: seconds(m[2])}));
const pngSize = (file) => {
  const data = readFileSync(file);
  return data.length >= 24 && data.toString('latin1', 1, 4) === 'PNG' ? {width: data.readUInt32BE(16), height: data.readUInt32BE(20)} : null;
};

/** The worst of the checks; an unrun one outranks a warning, so a partial report never reads as nearly fine. */
export const overall = (checks) => ['fail', 'not-run', 'warn'].find((s) => checks.some((c) => c.status === s))?.replace('not-run', 'incomplete') ?? 'pass';

/**
 * `probe(file, {signal})` answers ffprobe's JSON and `ffmpeg(args, {signal})` its log; without them the media checks
 * are not run. `artifacts` are the render's `{name, kind, format, sha256}`.
 */
export const inspectRender = async ({outDir, doc, manifest, artifacts, revision, probe, ffmpeg, signal, deliverable}) => {
  const checks = [];
  const add = (id, status, detail, remedy, format) => checks.push({id, ...(format ? {format} : {}), status, detail, ...(status === 'pass' || !remedy ? {} : {remedy})});
  const expect = (id, ok, detail, remedy, format, otherwise = 'fail') => add(id, ok ? 'pass' : otherwise, detail, remedy, format);
  /** Runs a tool; when it cannot, says so instead of guessing. */
  const run = async (id, format, tool, work) => {
    if (!tool) return add(id, 'not-run', 'no media tool was available', 'inspect again where FFmpeg is installed', format);
    try { return await work(); } catch (error) {
      if (signal?.aborted) throw error;
      add(id, 'not-run', `the tool failed: ${String(error.message).slice(0, 200)}`, 'check the FFmpeg installation, then render again', format);
    }
  };

  const listed = artifacts.filter((a) => a.name !== 'manifest.json');
  const changed = [];
  for (const {name, sha256} of artifacts) {
    const file = path.join(outDir, name);
    if (!existsSync(file) || await hashFile(file) !== sha256) changed.push(name);
  }
  expect('file-hashes', !changed.length, changed.length ? `changed or missing: ${changed.join(', ')}` : `${artifacts.length} files match`, 'render again; do not edit exported files');

  const mix = doc.audio?.mix ?? {};
  const target = {targetLufs: mix.targetLufs ?? -16, truePeakDb: mix.truePeakDb ?? -1};
  const spoken = doc.timeline.scenes.some((s) => s.narration?.some((n) => n.assetId));
  const sounding = spoken || ['music', 'sfx', 'tracks'].some((kind) => doc.audio?.[kind]?.some((t) => t.assetId && !t.muted));
  const fps = manifest.fps, slack = Math.max(0.1, 2 / fps);

  for (const format of manifest.formats) {
    const video = path.join(outDir, `video-${format}.mp4`), size = manifest.output[format];
    const poster = path.join(outDir, `poster-${format}.png`);
    const drawn = existsSync(poster) ? pngSize(poster) : null;
    expect('poster-size', drawn?.width === size.width && drawn?.height === size.height, drawn ? `${drawn.width}x${drawn.height}` : 'no readable PNG', 'render the poster again', format);

    await run('streams', format, probe, async () => {
      const found = await probe(video, {signal});
      const picture = found.streams?.find((s) => s.codec_type === 'video'), sound = found.streams?.find((s) => s.codec_type === 'audio');
      expect('streams', !!picture && !!sound, `picture ${picture?.codec_name ?? 'missing'}, sound ${sound?.codec_name ?? 'missing'}`, 'render again', format);
      if (!picture) return;
      expect('frame-size', picture.width === size.width && picture.height === size.height, `${picture.width}x${picture.height}, expected ${size.width}x${size.height}`, 'render again after clearing this shape’s cache', format);
      expect('frame-rate', Math.abs(ratio(picture.r_frame_rate) - fps) < 0.01, `${picture.r_frame_rate}, expected ${fps}`, 'render again after clearing the cache', format);
      const frames = Number(picture.nb_read_packets ?? picture.nb_frames);
      if (!Number.isFinite(frames)) add('frame-count', 'not-run', 'the container does not state it', undefined, format);
      else expect('frame-count', frames === manifest.frames, `${frames}, expected ${manifest.frames}`, 'clear the segment cache and render again', format);
      const length = Number(found.format?.duration);
      expect('duration', Math.abs(length - manifest.seconds) <= slack, `${length} s, expected ${manifest.seconds} s`, 'check scene durations, then render again', format);
      const drift = Math.abs(Number(picture.duration) - Number(sound?.duration));
      if (!Number.isFinite(drift)) add('av-drift', 'not-run', 'stream durations are not stated', undefined, format);
      else add('av-drift', drift <= slack ? 'pass' : drift <= 0.5 ? 'warn' : 'fail', `${drift.toFixed(3)} s between picture and sound`, 'check clip lengths against the timeline', format);
      if (manifest.chapterMarks) expect('chapters', found.chapters?.length === manifest.chapterMarks, `${found.chapters?.length ?? 0} of ${manifest.chapterMarks}`, 'chapters.json still lists every scene', format, 'warn');
    });

    await run('loudness', format, ffmpeg, async () => {
      const measured = parseLoudness((await ffmpeg(measureArgs(video, target), {signal})).stderr ?? '');
      if (!measured) return add('loudness', sounding ? 'fail' : 'pass', sounding ? 'silent or unmeasurable, but the timeline has sound' : 'silent, as the timeline is', 'check the audio tracks and volumes', format);
      expect('loudness', Math.abs(measured.i - target.targetLufs) <= 1.5, `${measured.i} LUFS, target ${target.targetLufs}`, 'adjust the mix target or track volumes', format, 'warn');
      add('true-peak', measured.tp > 0 ? 'fail' : measured.tp > target.truePeakDb + 0.5 ? 'warn' : 'pass', `${measured.tp} dBTP, limit ${target.truePeakDb}`, 'lower the loudest track or the true peak limit', format);
    });
    if (sounding) {
      await run('silence', format, ffmpeg, async () => {
        const gaps = parseSilence((await ffmpeg(silenceArgs(video), {signal})).stderr ?? '');
        expect('silence', !gaps.length, gaps.length ? `${gaps.length} silent stretches, longest ${Math.max(...gaps)} s` : 'no stretch over 5 s', 'listen there; add sound or shorten the scene', format, 'warn');
      });
    }
  }

  const words = doc.timeline.scenes.some((s) => s.narration?.some((n) => n.text?.trim()));
  const srt = path.join(outDir, 'captions.srt');
  if (existsSync(srt)) {
    const cues = parseSrt(readFileSync(srt, 'utf8'));
    const bad = cues.filter((c, i) => !(c.end > c.start) || c.end > manifest.seconds + slack || (i && c.start < cues[i - 1].end - 0.002));
    expect('captions', cues.length > 0 && !bad.length, `${cues.length} cues, ${bad.length} out of order or range`, 'check narration timing');
  } else if (words) add('captions', 'fail', 'narration has no caption file', 'render again');

  const unverified = manifest.assets.filter((a) => !a.rights?.status || a.rights.status === 'unverified').map((a) => a.id);
  expect('rights', !unverified.length, unverified.length ? `unverified: ${unverified.join(', ')}` : 'every used asset has recorded rights', 'record where each came from before publishing', undefined, 'warn');
  // A final render is refused before this when blocked; on a preview it is what stands between it and a final one.
  if (deliverable) expect('deliverable', deliverable.ok, deliverable.ok ? `cleared for ${deliverable.use} use` : `blocked for ${deliverable.use} use: ${deliverable.blocked.map((i) => i.name).join(', ')}`, 'confirm the rights or replace the asset before a final render', undefined, 'warn');
  for (const [i, warning] of (manifest.warnings ?? []).entries()) add(`render-warning-${i + 1}`, 'warn', typeof warning === 'string' ? warning : `${warning.code}: ${warning.message}`);

  return {
    schemaVersion: 1, status: overall(checks), ...(revision ? {revision} : {}), documentHash: manifest.documentHash, engine: manifest.engine, quality: manifest.quality,
    // What the report is about: the revision's content, the settings asked for, the files and the assets in them.
    revisionHash: manifest.documentHash, formats: manifest.formats, output: manifest.output, ...(manifest.encoding ? {encoding: manifest.encoding} : {}),
    assets: manifest.assets, ...(deliverable ? {rights: {use: deliverable.use, ok: deliverable.ok, items: deliverable.items.map(({assetId, status, reasons}) => ({assetId, status, reasons}))}} : {}),
    files: listed.map(({name, sha256}) => ({name, sha256})), checks, creativeReview: 'pending: a person still has to watch and listen',
  };
};
