// Automated checks on a finished video. Exits with an error if any check fails.
// Usage: node scripts/check.mjs <video.mp4> <project.json> <landscape|portrait>
import path from 'node:path';
import {config, readJson, remotionResult} from './lib/studio.mjs';

const [file, projectFile, format] = process.argv.slice(2);
const {output} = config();
const project = readJson(path.resolve(projectFile));
const run = (tool, args) => {
  const r = remotionResult([tool, ...args]);
  if (r.status !== 0) throw new Error(r.stderr);
  return r;
};
const video_ = path.resolve(file);
const info = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', video_]).stdout);
const video = info.streams.find((s) => s.codec_type === 'video');
const sound = info.streams.find((s) => s.codec_type === 'audio');
const seconds = Number(info.format.duration);
const log = run('ffmpeg', ['-hide_banner', '-i', video_, '-vn', '-af', 'silencedetect=noise=-45dB:d=1.5,loudnorm=print_format=json', '-f', 'null', '-']).stderr;
const loud = JSON.parse(log.slice(log.lastIndexOf('{'), log.lastIndexOf('}') + 1));
const size = output.formats[format];
const target = project.duration?.targetSeconds;
const max = project.duration?.maxSeconds ?? (target ? target * 1.25 : 600);
const min = project.duration?.minSeconds ?? (target ? target * 0.75 : 3);

let failed = 0;
const check = (name, ok, detail) => {
  failed += !ok;
  console.log(ok ? 'PASS' : 'FAIL', name.padEnd(28), detail);
};
check('resolution', video.width === size.width && video.height === size.height, `${video.width}x${video.height}`);
check('frame rate', video.r_frame_rate === `${output.fps}/1`, video.r_frame_rate);
check('length', seconds >= min && seconds <= max, `${seconds.toFixed(1)} s (allowed ${Math.round(min)}-${Math.round(max)})`);
check('has sound', !!sound, sound?.codec_name ?? 'none');
// A captions-only video has quiet background music and no speech, so speech loudness does not apply.
if ((project.voice?.engine ?? readJson('config/voice.json').engine) !== 'none') {
  check('loudness (-24 to -13 LUFS)', +loud.input_i > -24 && +loud.input_i < -13, `${loud.input_i} LUFS`);
  // The pause a video ends on is deliberate (profiles allow up to 2 s after the last line), so it does not count.
  const gaps = [...log.matchAll(/silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g)].filter((m) => !(seconds - m[1] < 0.2 && +m[2] <= 2.6));
  check('no long silences', !gaps.length, gaps.length ? `found at ${gaps.map((m) => (m[1] - m[2]).toFixed(1)).join(', ')} s` : 'none over 1.5 s before the ending');
}
check('no clipping', +loud.input_tp <= 0, `true peak ${loud.input_tp} dB`);
process.exit(failed ? 1 : 0);
