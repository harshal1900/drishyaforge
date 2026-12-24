// Peaks of an asset's sound for drawing a waveform. FFmpeg writes a small mono copy to a temporary file, which is
// read in pieces and deleted. Results are cached in the project by the source's content.
import {randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, openSync, closeSync, readFileSync, readSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {sourcePath} from '../render/preflight.mjs';
import {EngineError} from '../schema.mjs';
import {TAG} from '../owner.mjs';

export const BUCKETS = {min: 16, max: 4000, default: 800};
const RATE = 8000;
const MAX_RUNNING = 2;
const running = new Map();

export const waveformArgs = (input, output) => ['-v', 'error', '-y', '-protocol_whitelist', 'file', '-i', input,
  '-map', '0:a:0', '-ac', '1', '-ar', String(RATE), '-c:a', 'pcm_s16le', output];

/** Where the samples start and how long they are, from the chunks of a WAV header. */
const dataChunk = (fd) => {
  const head = Buffer.alloc(4096);
  const read = readSync(fd, head, 0, head.length, 0);
  if (head.toString('latin1', 0, 4) !== 'RIFF' || head.toString('latin1', 8, 12) !== 'WAVE') return null;
  for (let at = 12; at + 8 <= read; ) {
    const length = head.readUInt32LE(at + 4);
    if (head.toString('latin1', at, at + 4) === 'data') return {start: at + 8, length};
    at += 8 + length + (length % 2);
  }
  return null;
};

/** The loudest sample in each of `buckets` equal stretches, from 0 to 1. */
export const peaksOfWav = (file, buckets) => {
  const fd = openSync(file, 'r');
  try {
    const data = dataChunk(fd);
    const samples = data ? Math.floor(data.length / 2) : 0;
    if (!samples) throw new EngineError('FFMPEG_FAILED', 'the sound could not be read');
    const count = Math.min(buckets, samples);
    const peaks = new Array(count).fill(0);
    const chunk = Buffer.alloc(64 * 1024);
    for (let sample = 0; sample < samples; ) {
      const read = readSync(fd, chunk, 0, Math.min(chunk.length, (samples - sample) * 2), data.start + sample * 2);
      if (read < 2) break; // a header that promises more than the file holds
      for (let i = 0; i + 1 < read; i += 2, sample++) {
        const bucket = Math.floor((sample * count) / samples), value = Math.abs(chunk.readInt16LE(i));
        if (value > peaks[bucket]) peaks[bucket] = value;
      }
    }
    return {seconds: Math.round((samples / RATE) * 1000) / 1000, peaks: peaks.map((p) => Math.round(Math.min(1, p / 32767) * 1000) / 1000)};
  } finally {
    closeSync(fd);
  }
};

/**
 * `{assetId, seconds, buckets, peaks}` for an audio asset or a video asset with sound. `run(args, {signal})` runs
 * FFmpeg; the default is the bundled one. Peak `i` covers `seconds / buckets` of the source from `i` times that.
 */
export const waveform = async ({projectDir, asset, buckets = BUCKETS.default, run, signal}) => {
  if (!Number.isInteger(buckets) || buckets < BUCKETS.min || buckets > BUCKETS.max) throw new EngineError('BAD_REQUEST', `buckets must be a whole number from ${BUCKETS.min} to ${BUCKETS.max}`);
  if (!['audio', 'video'].includes(asset.kind) || asset.hasAudio === false) throw new EngineError('BAD_REQUEST', `asset "${asset.id}" has no sound`);
  const source = sourcePath(projectDir, asset);
  const cacheDir = path.join(projectDir, 'cache', 'waveforms');
  const key = /^[0-9a-f]{64}$/.test(asset.sha256 ?? '') ? asset.sha256 : null;
  const cached = key && path.join(cacheDir, `${key}-${buckets}.json`);
  if (cached && existsSync(cached)) {
    try { return {assetId: asset.id, ...JSON.parse(readFileSync(cached, 'utf8'))}; } catch { rmSync(cached, {force: true}); }
  }
  // Two requests for the same picture share one run.
  const id = `${source}\0${buckets}`;
  if (!running.has(id)) {
    if (running.size >= MAX_RUNNING) throw new EngineError('BUSY', 'other waveforms are being read; try again shortly');
    const work = (async () => {
      mkdirSync(cacheDir, {recursive: true});
      const temporary = path.join(cacheDir, `tmp-${TAG}-${randomBytes(4).toString('hex')}`);
      try {
        await (run ?? (await import('../render/heavy.mjs')).ffmpeg)(waveformArgs(source, `${temporary}.wav`), {signal});
        const {seconds, peaks} = peaksOfWav(`${temporary}.wav`, buckets);
        const result = {seconds, buckets: peaks.length, peaks};
        if (cached) {
          writeFileSync(`${temporary}.json`, JSON.stringify(result));
          renameSync(`${temporary}.json`, cached);
        }
        return result;
      } finally {
        rmSync(`${temporary}.wav`, {force: true});
        rmSync(`${temporary}.json`, {force: true});
      }
    })().finally(() => running.delete(id));
    running.set(id, work);
  }
  return {assetId: asset.id, ...(await running.get(id))};
};
