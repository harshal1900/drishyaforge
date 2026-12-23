// Optional local transcription. Nothing is bundled, installed or downloaded: until code registers an adapter for a
// tool the person already installed, this reports unavailable. Audio is never sent anywhere.
//   adapter: {id, local: true, available() -> boolean, transcribe(file, {language, signal}) -> {words} | {segments}}
import {EngineError} from '../schema.mjs';
import {parseTranscript} from './transcript.mjs';

let adapter = null;

export const registerTranscriber = (candidate) => {
  if (!/^[\w-]+$/.test(candidate?.id ?? '') || candidate.local !== true || typeof candidate.available !== 'function' || typeof candidate.transcribe !== 'function') {
    throw new EngineError('BAD_REQUEST', 'a transcriber needs id, local: true, available() and transcribe()');
  }
  adapter = candidate;
};
export const clearTranscriber = () => { adapter = null; };

export const transcriptionCapabilities = async () => {
  const available = !!adapter && !!(await adapter.available());
  return available ? {available, id: adapter.id}
    : {available, reason: 'no local transcription tool is set up', alternative: 'import an SRT, VTT or word-timing JSON file, or type the transcript'};
};

export const transcribe = async (assetId, file, {language = 'en', signal} = {}) => {
  const capability = await transcriptionCapabilities();
  if (!capability.available) throw new EngineError('UNAVAILABLE', `${capability.reason}; ${capability.alternative}`);
  const result = await adapter.transcribe(file, {language, signal});
  // Model output is untrusted: it goes through the same parser as an imported file.
  return [{op: 'setTranscript', assetId, segments: parseTranscript(JSON.stringify(result), 'json'), source: `local:${adapter.id}`}];
};
