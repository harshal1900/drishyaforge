// Records one narration line so its delivery can be heard before the whole video is narrated. It runs the
// existing narrator, so an unchanged line is reused. Usage:
//   node engine/audio/preview.mjs --text "…" [--voice am_puck] [--speed 1] [--delivery conversational] [--language hi]
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {publicDir, root} from '../../scripts/lib/workspace.mjs';
import {EngineError} from '../schema.mjs';
import {builtInReads, builtInVoice, lineLanguage} from './language.mjs';
import {directLine, kokoroInstalled} from './voice.mjs';

export const previewPlan = (line, {brief} = {}) => {
  if (typeof line?.text !== 'string' || !line.text.trim() || line.text.length > 2000) throw new EngineError('BAD_REQUEST', 'give 1 to 2000 characters of text');
  const language = lineLanguage(line, brief);
  if (!builtInReads(line.text, language)) throw new EngineError('UNSUPPORTED', `the local voice cannot read this "${language}" line here; languages besides English need eSpeak NG (DRISHYAFORGE_ESPEAK_BIN)`);
  const direction = directLine(line, {brief});
  direction.voice = builtInVoice(direction.voice, language);
  if (!direction.supported) throw new EngineError('UNSUPPORTED', direction.warnings[0]);
  if (!/^[\w-]+$/.test(direction.voice)) throw new EngineError('BAD_REQUEST', 'unknown voice name');
  const take = createHash('sha1').update(JSON.stringify([line.text, direction.voice, direction.speed, ...(language === 'en' ? [] : [language])])).digest('hex').slice(0, 12);
  return {
    direction,
    spec: {episode: 'voice-preview', take, scenes: [{id: 'line', say: [line.text]}]},
    project: {language, voice: {engine: 'kokoro', voice: direction.voice, speed: direction.speed}},
  };
};

const narrate = (args) => new Promise((resolve, reject) => {
  spawn(process.execPath, args, {cwd: root, stdio: 'inherit'}).on('error', reject)
    .on('exit', (code) => (code === 0 ? resolve() : reject(new EngineError('PROVIDER_FAILED', `the narrator stopped with code ${code}`))));
});

/** Returns {file, seconds, warnings}. `run` and `installed` are injectable. */
export const previewLine = async (line, {brief, run = narrate, installed = kokoroInstalled} = {}) => {
  const {spec, project, direction} = previewPlan(line, {brief});
  if (!installed()) throw new EngineError('UNAVAILABLE', 'the local voice is not installed; run npm run setup');
  const dir = path.join(publicDir(), 'episodes', spec.episode, spec.take);
  mkdirSync(dir, {recursive: true});
  const files = {spec: path.join(dir, 'spec.json'), project: path.join(dir, 'project.json')};
  writeFileSync(files.spec, JSON.stringify(spec));
  writeFileSync(files.project, JSON.stringify(project));
  await run([path.join(root, 'tts/narrate.mjs'), files.spec, files.project]);
  const [take] = JSON.parse(readFileSync(path.join(dir, 'narration.json'), 'utf8')).scenes.line;
  return {file: path.join(dir, take.file), seconds: take.seconds, warnings: direction.warnings};
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const {values} = parseArgs({options: {text: {type: 'string'}, voice: {type: 'string'}, speed: {type: 'string'}, delivery: {type: 'string'}, language: {type: 'string'}}});
    const {file, seconds, warnings} = await previewLine({text: values.text, voice: values.voice, speed: values.speed === undefined ? undefined : Number(values.speed), delivery: values.delivery, language: values.language});
    for (const warning of warnings) console.warn(warning);
    console.log(file, `${seconds.toFixed(2)} s`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
