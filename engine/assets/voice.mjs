// Whose voice is speaking, and whether that person agreed. A cloned voice or a real person's own voice needs a
// consent that a person recorded; no tool offered to agents can write one. The record is a statement, not proof.
import {EngineError} from '../schema.mjs';

export const PERSONAL_VOICES = ['cloned', 'user'];
const USES = ['noncommercial', 'commercial'];
const text = (v) => typeof v === 'string' && v.trim().length > 0;

export const needsConsent = (rights) => PERSONAL_VOICES.includes(rights?.voiceType);
/** What a consent is about: one voice of one service, or one recording. */
export const voiceKey = (rights, sha256) => (rights?.provider && rights.voice ? `voice:${rights.provider}:${rights.voice}` : `asset:${sha256}`);
/** DRISHYAFORGE_PERSONAL_VOICES lists the configured voices that are a real person's: "elevenlabs:abc123,alloy". */
export const isPersonalVoice = (env, provider, voice) => String(env?.DRISHYAFORGE_PERSONAL_VOICES ?? '').split(',')
  .map((v) => v.trim()).some((v) => v === voice || v === `${provider}:${voice}`);

/** One entry of a project's consent record. Call this only for a person's own words; `revoke` withdraws. */
export const makeConsent = ({voice, speaker, by, note, uses, expiresAt, revoke} = {}, at = new Date().toISOString()) => {
  if (!text(voice) || !text(by)) throw new EngineError('BAD_REQUEST', 'say which voice and who records this');
  if (revoke === true) return {voice, revoked: true, by, at};
  if (!text(speaker) || !text(note) || !Array.isArray(uses) || !uses.length || !uses.every((u) => USES.includes(u))) {
    throw new EngineError('BAD_REQUEST', `a consent needs the speaker, what it rests on and the uses (${USES.join(', ')})`);
  }
  if (expiresAt !== undefined && !(Date.parse(expiresAt) > 0)) throw new EngineError('BAD_REQUEST', 'expiresAt must be a date');
  return {voice, speaker, by, note, uses, ...(expiresAt ? {expiresAt} : {}), at};
};

/** The consent in force for a voice and use, or undefined. The latest entry about a voice decides. */
export const consentFor = (consents, voice, use, now = Date.now()) => {
  const last = (consents ?? []).filter((c) => c?.voice === voice).at(-1);
  if (!last || last.revoked || !text(last.speaker) || !text(last.by) || !last.uses?.includes(use)) return undefined;
  return last.expiresAt !== undefined && !(Date.parse(last.expiresAt) > now) ? undefined : last;
};
