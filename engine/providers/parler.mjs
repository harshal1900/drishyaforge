// Optional expressive voice for Hindi, Gujarati and Indian English: AI4Bharat's Indic Parler-TTS (Apache-2.0)
// run by the person's own Python through tts/indic_parler.py. The delivery is asked for in a short description,
// which is how the model is controlled: pace, pitch and liveliness are described, not set exactly. The publisher
// has not tested emotions for these three languages, so they are offered only when the person asks for that.
import {spawn} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {root} from '../../scripts/lib/workspace.mjs';
import {EngineError} from '../schema.mjs';
import {readWav} from './files.mjs';

/** Speakers the publisher recommends, woman then man. */
export const PARLER_SPEAKERS = Object.freeze({hi: ['Divya', 'Rohit'], gu: ['Neha', 'Yash'], en: ['Mary', 'Thoma']});
const EMOTIONS = {excited: 'happy', sad: 'sad'};

export const parlerDescription = ({voice, delivery = 'conversational', speed = 1, pitch = 0, intensity = 'medium'}) => [
  `${voice} speaks ${{low: 'in a fairly monotone way', medium: 'in a natural, conversational way', high: 'very expressively'}[intensity]}`,
  ` at a ${speed < 0.95 ? 'slow' : speed > 1.05 ? 'fast' : 'moderate'} pace with a ${pitch < 0 ? 'low' : pitch > 0 ? 'high' : 'moderate'} pitch.`,
  EMOTIONS[delivery] ? ` ${voice} sounds ${EMOTIONS[delivery]}.` : '',
  ' The recording is of very high quality, with the voice sounding clear and very close up.',
].join('');

/**
 * One helper process, kept while there are lines to say: loading the model takes far longer than a line.
 * An idle one does not keep Node alive, and ends when its input closes.
 */
const helper = (command, args, start = spawn) => {
  let child, log = '', buffer = '';
  const waiting = [];
  const hold = (on) => { for (const part of [child, child?.stdin, child?.stdout, child?.stderr]) part?.[on ? 'ref' : 'unref']?.(); };
  const fail = (error) => { child = undefined; for (const w of waiting.splice(0)) w.reject(error); };
  const launch = () => {
    child = start(command, args, {stdio: ['pipe', 'pipe', 'pipe'], env: {...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8'}});
    const own = child;
    buffer = '';
    child.stdin.on('error', () => {});
    child.stderr.on('data', (d) => { log = (log + d).slice(-500); });
    child.stdout.on('data', (d) => {
      buffer += d;
      for (let at; (at = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(at + 1)) {
        let answer;
        try { answer = JSON.parse(buffer.slice(0, at)); } catch { continue; }
        const next = waiting.shift();
        if (answer.ok) next?.resolve(); else next?.reject(new EngineError('PROVIDER_FAILED', `indic-parler: ${answer.error}`));
        if (!waiting.length) hold(false);
      }
    });
    child.on('error', (error) => own === child && fail(Object.assign(new EngineError('PROVIDER_CONFIG', `the Python for indic-parler could not be started (${error.code}); check DRISHYAFORGE_PARLER_PYTHON`), {billable: false})));
    child.on('close', (code) => own === child && fail(new EngineError('PROVIDER_FAILED', `indic-parler stopped: ${log.trim() || code}`)));
  };
  return (request, {signal, timeoutMs = 1_800_000} = {}) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new EngineError('CANCELLED', 'cancelled'));
    if (!child) launch();
    hold(true);
    const stop = (error) => { const own = child; fail(error); own?.kill(); };
    const onAbort = () => stop(new EngineError('CANCELLED', 'cancelled'));
    const timer = setTimeout(() => stop(new EngineError('PROVIDER_FAILED', 'indic-parler took too long')), timeoutMs);
    const done = (settle) => (value) => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); settle(value); };
    signal?.addEventListener('abort', onAbort, {once: true});
    waiting.push({resolve: done(resolve), reject: done(reject)});
    child.stdin.write(`${JSON.stringify(request)}\n`);
  });
};

const helpers = new Map();

export const parlerSpeech = ({python, model, tokenizer, untestedEmotions = false, start, timeoutMs}) => {
  const args = [path.join(root, 'tts/indic_parler.py'), model, ...(tokenizer ? [tokenizer] : [])];
  const key = JSON.stringify([python, args]);
  const send = start ? helper(python, args, start) : (helpers.get(key) ?? helpers.set(key, helper(python, args)).get(key));
  return {
    id: 'indic-parler', remote: false, origin: 'local', model: path.basename(model),
    languages: Object.keys(PARLER_SPEAKERS),
    deliveries: ['conversational', ...(untestedEmotions ? Object.keys(EMOTIONS) : [])],
    controls: {pitch: true, intensity: true},
    speed: {min: 0.8, max: 1.25},
    voiceFor: (name, language) => {
      const speakers = PARLER_SPEAKERS[String(language ?? 'en').toLowerCase().split(/[-_]/)[0]];
      if (!speakers) return null;
      return speakers.find((s) => s === name) ?? speakers[/^.m_/.test(name ?? '') ? 1 : 0];
    },
    rightsFor: () => ({license: 'Apache-2.0', credit: 'Indic Parler-TTS by AI4Bharat', url: 'https://huggingface.co/ai4bharat/indic-parler-tts', attributionRequired: false}),
    cost: () => 0,
    async synthesize({text, voice, delivery = 'conversational', speed = 1, pitch, intensity, signal}) {
      const dir = mkdtempSync(path.join(tmpdir(), 'df-parler-'));
      try {
        const out = path.join(dir, 'line.wav');
        await send({text, description: parlerDescription({voice, delivery, speed, pitch, intensity}), out, seed: 0}, {signal, timeoutMs});
        return readWav(readFileSync(out));
      } finally {
        rmSync(dir, {recursive: true, force: true});
      }
    },
  };
};
