// Listening to a project's own sound files on this computer: beats, transcripts and forced alignment. FFmpeg writes
// a temporary mono copy (the original is never changed); recognition and alignment use only programs the person
// installed and configured (recognisers.mjs). Everything comes back as proposed operations.
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {parseTranscript} from '../media/transcript.mjs';
import {sourcePath} from '../render/preflight.mjs';
import {readWav} from '../providers/files.mjs';
import {EngineError} from '../schema.mjs';
import {detectBeats} from './beats.mjs';
import {baseLanguage} from './language.mjs';
import {localSpeechFromEnv} from './recognisers.mjs';

const MAX_SECONDS = 1200;
// A transcript is read by the recogniser from the file, not held in memory, so whole recordings can be given to it.
const MAX_SPEECH_SECONDS = 4 * 3600;
let running = false;

export const pcmArgs = (input, output, rate, limit = MAX_SECONDS) => ['-v', 'error', '-y', '-protocol_whitelist', 'file', '-i', input,
  '-map', '0:a:0', '-t', String(limit), '-ac', '1', '-ar', String(rate), '-c:a', 'pcm_s16le', output];

/** What is set up here, without running anything. */
export const speechCapabilities = (env = process.env) => {
  let found;
  try { found = localSpeechFromEnv(env); } catch (error) { return {transcription: {available: false, reason: error.message}, alignment: {available: false, reason: error.message}}; }
  const {transcriber, aligner} = found;
  return {
    transcription: transcriber?.available() ? {available: true, id: transcriber.id} : {available: false, reason: 'set DRISHYAFORGE_WHISPER_BIN and DRISHYAFORGE_WHISPER_MODEL (df whisperModel; docs/MEDIA_INTAKE.md), or import a transcript file'},
    alignment: aligner?.available() ? {available: true, id: aligner.id, languages: aligner.languages} : {available: false, reason: 'set DRISHYAFORGE_MFA_BIN and DRISHYAFORGE_MFA_MODELS, or supply word timings'},
  };
};

const tool = (env, run, name) => {
  const found = localSpeechFromEnv(env, {run})[name];
  if (!found?.available()) throw new EngineError('UNAVAILABLE', speechCapabilities(env)[name === 'aligner' ? 'alignment' : 'transcription'].reason);
  return found;
};

const assetOf = (doc, assetId, limit = MAX_SECONDS) => {
  const asset = doc.assets.find((a) => a.id === assetId);
  if (!asset) throw new EngineError('NOT_FOUND', 'no such asset');
  if (!['audio', 'video'].includes(asset.kind) || asset.hasAudio === false) throw new EngineError('BAD_REQUEST', `asset "${assetId}" has no sound`);
  if (asset.duration > limit) throw new EngineError('UNSUPPORTED', `sound longer than ${limit / 60} minutes is not analysed; extract a part first`);
  return asset;
};

const withWav = async ({projectDir, asset, rate, limit, ffmpeg, signal}, work) => {
  const source = sourcePath(projectDir, asset);
  if (running) throw new EngineError('BUSY', 'other sound is being analysed; try again shortly');
  running = true;
  const dir = mkdtempSync(path.join(tmpdir(), 'df-analyse-'));
  try {
    const wav = path.join(dir, 'sound.wav');
    await (ffmpeg ?? (await import('../render/heavy.mjs')).ffmpeg)(pcmArgs(source, wav, rate, limit), {signal});
    return await work(wav);
  } finally {
    running = false;
    rmSync(dir, {recursive: true, force: true});
  }
};

/** 16-bit mono PCM to samples from -1 to 1. */
const samplesOf = (file) => {
  const {data} = readWav(readFileSync(file));
  let at = 12;
  while (data.toString('latin1', at, at + 4) !== 'data') at += 8 + data.readUInt32LE(at + 4) + (data.readUInt32LE(at + 4) % 2);
  const length = Math.floor(data.readUInt32LE(at + 4) / 2);
  return Float32Array.from({length}, (_, i) => data.readInt16LE(at + 8 + i * 2) / 32768);
};

export const findBeats = async ({projectDir, doc, assetId, minBpm, maxBpm, ffmpeg, signal}) => {
  const rate = 22050;
  const found = await withWav({projectDir, asset: assetOf(doc, assetId), rate, ffmpeg, signal}, (wav) => detectBeats({rate, samples: samplesOf(wav)}, {minBpm, maxBpm}));
  const {bpm, beats, confidence} = found;
  return {assetId, bpm, confidence, beats, ops: beats.length ? [{op: 'setBeats', assetId, beats: {bpm, confidence, beats}}] : []};
};

export const transcribeAsset = async ({projectDir, doc, assetId, language, env = process.env, run, ffmpeg, signal}) => {
  const transcriber = tool(env, run, 'transcriber');
  const code = baseLanguage(language ?? doc.brief.language);
  const asset = assetOf(doc, assetId, MAX_SPEECH_SECONDS);
  const result = await withWav({projectDir, asset, rate: 16000, limit: MAX_SPEECH_SECONDS, ffmpeg, signal}, (wav) => transcriber.transcribe(wav, {language: code, seconds: asset.duration, signal}));
  // Model output is untrusted: it goes through the same parser as an imported file.
  return {assetId, language: code, ops: [{op: 'setTranscript', assetId, segments: parseTranscript(JSON.stringify(result), 'json'), source: `local:${transcriber.id}`}]};
};

/** A recorded narration line against its own words. `words` can be given to mouth cues under the line's id. */
export const alignTake = async ({projectDir, doc, lineId, env = process.env, run, ffmpeg, signal}) => {
  const aligner = tool(env, run, 'aligner');
  const line = doc.timeline.scenes.flatMap((s) => s.narration ?? []).find((n) => n.id === lineId);
  if (!line) throw new EngineError('NOT_FOUND', 'no such narration line');
  if (!line.assetId) throw new EngineError('BAD_REQUEST', `line "${lineId}" has no recording to align`);
  // Aligning half a line against the whole file would replace the word timings of its other half.
  if (line.in !== undefined || line.out !== undefined) throw new EngineError('BAD_REQUEST', `line "${lineId}" plays part of its recording; its word times are already in the recording's transcript`);
  const language = baseLanguage(line.language ?? doc.brief.language);
  const asset = assetOf(doc, line.assetId);
  const aligned = await withWav({projectDir, asset, rate: 16000, ffmpeg, signal}, (wav) => aligner.align(wav, line.text, {language, seconds: line.seconds ?? asset.duration, signal}));
  return {lineId, language, ...aligned, ops: [{op: 'setTranscript', assetId: asset.id, segments: parseTranscript(JSON.stringify({words: aligned.words}), 'json'), source: `local:${aligner.id}`}]};
};

/** The stored beats of the file behind a music, effect or extra track. */
export const storedBeats = (doc, trackId) => {
  const item = [...doc.audio.music, ...doc.audio.sfx, ...(doc.audio.tracks ?? [])].find((t) => t.id === trackId);
  if (!item) throw new EngineError('BAD_REQUEST', `no sound "${trackId}"`);
  return (doc.audio.beats ?? []).find((b) => b.assetId === item.assetId);
};
