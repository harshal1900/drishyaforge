// Keeps each line the local voice has recorded, so only changed lines are recorded again, whatever scene or
// position they move to. The key covers the text, voice settings, language, and the files that fix the model,
// the voice package version and its settings.
import {createHash} from 'node:crypto';
import {constants, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {root} from '../../scripts/lib/workspace.mjs';
import {TAG} from '../owner.mjs';

const VOICE_FILES = ['tts/narrate.mjs', 'engine/audio/kokoro-speak.mjs', 'engine/audio/espeak.mjs', 'tts/package.json', 'tts/package-lock.json', 'config/voice.json'];

export const localVoiceHash = (base = root) => {
  const hash = createHash('sha256');
  for (const name of VOICE_FILES) {
    const file = path.join(base, name);
    hash.update(name).update('\0').update(existsSync(file) ? readFileSync(file) : '').update('\0');
  }
  return hash.digest('hex').slice(0, 16);
};

// A take made with sound timings differs in what is known about it, so the two are kept apart.
export const openLineCache = (dir, identity = `${localVoiceHash()}${process.env.DRISHYAFORGE_KOKORO_TIMESTAMPS === 'yes' ? ':timestamps' : ''}`) => {
  const key = ({text, voice, speed, language}) => createHash('sha256').update(JSON.stringify([identity, language, voice, speed, text])).digest('hex').slice(0, 32);
  const wav = (k) => path.join(dir, `${k}.wav`), note = (k) => path.join(dir, `${k}.json`);
  return {
    key,
    /** {file, name, seconds} of a finished take, or null. */
    get(line) {
      const k = key(line);
      if (!existsSync(note(k)) || !existsSync(wav(k))) return null;
      const {seconds, phones} = JSON.parse(readFileSync(note(k), 'utf8'));
      return seconds > 0 ? {file: wav(k), name: `${k}.wav`, seconds, ...(phones ? {phones} : {})} : null;
    },
    /** The note is written last, so a stopped run leaves nothing that looks finished. */
    put(line, source, {file, ...take}) {
      mkdirSync(dir, {recursive: true});
      const k = key(line), partial = `${wav(k)}.${TAG}.partial`;
      copyFileSync(source, partial, constants.COPYFILE_FICLONE);
      renameSync(partial, wav(k));
      writeFileSync(note(k), JSON.stringify(take) + '\n');
      return {file: wav(k), name: `${k}.wav`, seconds: take.seconds, ...(take.phones ? {phones: take.phones} : {})};
    },
  };
};
