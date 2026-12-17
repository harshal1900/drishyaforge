import {createHash, randomBytes} from 'node:crypto';
import {createReadStream, readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import path from 'node:path';

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');
export const fileHash = (file) => sha256(readFileSync(file));
export const token = () => randomBytes(32).toString('base64url');

/** JSON with sorted keys, so equal content always has the same fingerprint. */
export const canonical = (value) =>
  Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
  : value && typeof value === 'object' ? `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`
  : JSON.stringify(value ?? null);

export const dataHome = () => path.resolve(process.env.DRISHYAFORGE_PUBLISH_HOME || path.join(homedir(), '.drishyaforge', 'publishing'));

/** Removes sign-in secrets and upload addresses before anything is logged or shown. */
export const redact = (text) => String(text)
  .replace(/(Bearer\s+)[\w.~+/=-]+/gi, '$1[hidden]')
  .replace(/((?:access|refresh|id)_token|client_secret|code_verifier|upload_id|code)(["']?\s*[=:]\s*["']?)[\w.~+/=-]+/gi, '$1$2[hidden]')
  .replace(/\bya29\.[\w.-]+|\b1\/\/[\w-]{20,}|\bGOCSPX-[\w-]+/g, '[hidden]');

export class Refused extends Error {}
export const refuse = (message) => { throw new Refused(message); };
