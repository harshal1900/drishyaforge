// Speaks one line with the first configured service that can perform it, reusing a finished take for the same
// text, voice and delivery. Returns {take: null} when only the built-in local voice is left.
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, utimesSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {expressiveChain} from '../audio/voice.mjs';
import {isPersonalVoice} from '../assets/voice.mjs';
import {EngineError} from '../schema.mjs';
import {ledgerDirFromEnv, limitsFromEnv, openLedger, requireConsent, spend} from './budget.mjs';
import {readWav, save} from './files.mjs';
import {generatedRights, termsFrom} from './rights.mjs';
import {TERMS, voiceChain} from './voice.mjs';

/** The parts of a line's direction besides delivery and pace that were asked for, as {control: value}. */
export const asked = ({pitch, intensity, emphasis}) => ({
  ...(pitch ? {pitch} : {}), ...(intensity && intensity !== 'medium' ? {intensity} : {}), ...(emphasis?.length ? {emphasis} : {}),
});

/** What a service would not do of a line, as [{control, asked, performed, reason}]. */
const refused = (provider, line, attempt) => {
  const {delivery = 'conversational', speed = 1} = line;
  return [
    ...(attempt.delivery === delivery ? [] : [{control: 'delivery', asked: delivery, performed: attempt.delivery, reason: `${provider.id} cannot perform "${delivery}"; the line was read conversationally`}]),
    ...(attempt.speed === speed ? [] : [{control: 'speed', asked: speed, performed: attempt.speed, reason: `${provider.id} allows speed ${provider.speed.min} to ${provider.speed.max}; ${attempt.speed} was used`}]),
    ...Object.entries(asked(line)).filter(([control]) => !provider.controls?.[control])
      .map(([control, value]) => ({control, asked: value, performed: null, reason: `${provider.id} has no ${control} control; it was not applied`})),
  ];
};
const CODES = {delivery: 'DELIVERY_UNSUPPORTED', speed: 'SPEED_LIMITED'};

// Nothing later in the same run can succeed after these, so the service is not asked again.
const GIVE_UP = new Set(['CONSENT_REQUIRED', 'BUDGET_EXCEEDED', 'PROVIDER_CONFIG', 'QUOTA_EXCEEDED', 'NOT_ENTITLED']);

const ordered = (env, configured, enabled) => {
  const order = String(env.DRISHYAFORGE_VOICE_PROVIDERS ?? '').split(',').map((s) => s.trim());
  const at = (p) => (order.includes(p.id) ? order.indexOf(p.id) : order.length);
  return [...configured, ...enabled].sort((a, b) => at(a) - at(b));
};

export const createSpeaker = (options = {}) => {
  const {env = process.env, cacheDir, ledgerDir, chain, billing, fetch, sleep, signal, permit, scope, onFailedCharge, now = () => new Date().toISOString()} = options;
  const limits = limitsFromEnv(env);
  // Voices a person enabled in this process (engine/audio/voice.mjs) come after the configured services, unless
  // DRISHYAFORGE_VOICE_PROVIDERS names one, which then keeps its place in the order.
  const providers = chain ?? ordered(env, voiceChain(env, {fetch, sleep, timeoutMs: limits.timeoutMs}), expressiveChain());
  const dead = new Set();

  // English and an unversioned service add nothing, so takes recorded before these were in the key are still found.
  const keyOf = (provider, {text, voice, delivery, speed, language = 'en', extra = {}}) => createHash('sha256').update(JSON.stringify([provider.id, provider.origin, provider.model, voice, delivery, speed, text,
    ...(language === 'en' && !provider.version ? [] : [language, provider.version ?? null]), ...(Object.keys(extra).length ? [extra] : [])])).digest('hex').slice(0, 32);

  // A service that states its languages is never handed a line in another one.
  const speaks = (p, language = 'en') => !p.languages || p.languages.includes(language.toLowerCase().split(/[-_]/)[0]);

  /** What the chain would try first for a line, without sending anything. */
  const plan = (line) => {
    const {delivery = 'conversational', speed = 1, voice: name, text, language} = line;
    const spoken = providers.filter((p) => speaks(p, language));
    const performs = (p) => (p.deliveriesFor?.(language) ?? p.deliveries).includes(delivery);
    const able = spoken.filter(performs);
    return [...able, ...spoken.filter((p) => !able.includes(p))].filter((p) => !dead.has(p.id)).map((provider) => ({
      provider, voice: provider.voiceFor(name, language), text, language,
      delivery: performs(provider) ? delivery : 'conversational',
      speed: Math.min(provider.speed.max, Math.max(provider.speed.min, speed)),
      // Only what this service can be asked for is sent to it.
      extra: Object.fromEntries(Object.entries(asked(line)).filter(([control]) => provider.controls?.[control])),
    }));
  };

  // Which voice spoke, and whether it is a real person's, belong to the take's record.
  const voiced = (rights, provider, voice) => ({...rights, voice, ...(isPersonalVoice(env, provider.id, voice) ? {voiceType: 'cloned'} : {})});

  const record = async (provider, take) => {
    // A real person's voice with no consent on record is refused before anything is sent or charged.
    if (permit && isPersonalVoice(env, provider.id, take.voice) && !permit(`voice:${provider.id}:${take.voice}`)) {
      throw new EngineError('RIGHTS_REFUSED', `no recorded consent for this person's voice (voice:${provider.id}:${take.voice}); a person records it`);
    }
    const known = path.join(cacheDir, `${keyOf(provider, take)}.json`);
    if (existsSync(known)) {
      const saved = JSON.parse(readFileSync(known, 'utf8'));
      const file = path.join(cacheDir, saved.file);
      // Marked as used, so eviction takes others first.
      if (existsSync(file)) utimesSync(known, new Date(), new Date());
      if (existsSync(file)) return {...saved, rights: voiced(saved.rights, provider, take.voice), file, seconds: readWav(readFileSync(file)).seconds, reused: true};
    }
    if (provider.remote) requireConsent(env, 'the narration text');
    const {text, voice, delivery, speed, language, extra} = take;
    const account = {ledger: openLedger(ledgerDir ?? ledgerDirFromEnv(env)), limits, billing, env};
    const usd = provider.cost(text);
    const sound = await spend(account, {provider: provider.id, kind: 'voice', usd, ...scope},
      () => provider.synthesize({text, voice, delivery, speed, language, ...extra, signal}).catch((error) => {
        // A request the service may have billed is part of the usage record even though no take came of it.
        if (error.billable !== false) onFailedCharge?.({provider: provider.id, estimatedUsd: usd});
        throw error;
      }));
    const {file} = save(cacheDir, sound.data, {prefix: 'ai-voice', extension: '.wav'});
    const terms = TERMS[provider.id];
    const rights = generatedRights({provider: provider.id, model: provider.model, input: text, type: 'audio', terms: termsFrom(env[terms?.env]), termsUrl: terms?.url, now: now(), voice: provider.rightsFor?.(language)});
    writeFileSync(known, JSON.stringify({file: path.basename(file), provider: provider.id, rights}, null, 2) + '\n');
    return {file, seconds: sound.seconds, provider: provider.id, rights: voiced(rights, provider, voice), reused: false};
  };

  return {
    providers,
    /** The same speaker with only the services that run on this machine. */
    localOnly: () => createSpeaker({...options, chain: providers.filter((p) => !p.remote)}),
    /** The estimated charge for one line, without sending it. `usd` is null when no price is configured. */
    estimate(line) {
      const first = plan(line).find((p) => p.voice);
      if (!first) return {provider: 'built-in', usd: 0};
      const note = cacheDir && path.join(cacheDir, `${keyOf(first.provider, first)}.json`);
      // Free only while the sound is still there: a note alone would let a paid call pass as already paid for.
      if (note && existsSync(note) && existsSync(path.join(cacheDir, JSON.parse(readFileSync(note, 'utf8')).file))) return {provider: first.provider.id, usd: 0, cached: true};
      const usd = first.provider.cost(first.text);
      return {provider: first.provider.id, usd: Number.isFinite(usd) ? usd : null};
    },
    /** Which service would read a line and what it would leave out, without sending anything; null for the built-in voice. */
    choose(line) {
      const first = plan(line).find((p) => p.voice);
      return first ? {provider: first.provider.id, remote: first.provider.remote, voice: first.voice, delivery: first.delivery, speed: first.speed, unsupported: refused(first.provider, line, first)} : null;
    },
    /** `line`: {text, voice, delivery, speed, pitch?, intensity?, emphasis?}. Returns {take, warnings: [{code, message}], error?}. */
    async speak(line) {
      const warnings = [];
      let failure;
      for (const p of providers) if (!speaks(p, line.language)) warnings.push({code: 'LANGUAGE_UNSUPPORTED', message: `${p.id} does not speak "${line.language ?? 'en'}" and was not used`});
      for (const attempt of plan(line)) {
        const {provider} = attempt;
        if (!attempt.voice) { warnings.push({code: 'VOICE_FALLBACK', message: `${provider.id} has no voice configured for "${line.voice}"`}); continue; }
        try {
          const take = await record(provider, attempt);
          warnings.push(...refused(provider, line, attempt).map((u) => ({code: CODES[u.control] ?? 'CONTROL_UNSUPPORTED', message: u.reason})));
          return {take: {...take, delivery: attempt.delivery}, warnings};
        } catch (error) {
          if (signal?.aborted || error.code === 'CANCELLED' || error.code === 'RIGHTS_REFUSED' || !(error instanceof EngineError)) throw error;
          if (GIVE_UP.has(error.code) || error.status === 401 || error.status === 403) dead.add(provider.id);
          failure = error;
          warnings.push({code: 'VOICE_FALLBACK', message: `${provider.id} was not used: ${error.message}`});
        }
      }
      return {take: null, warnings, error: failure};
    },
  };
};
