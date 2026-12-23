// Model output is untrusted. It is accepted only as a list of client operations that applies cleanly to the
// current document and cannot name a file, a URL or anything outside the project.
import {applyOps, CLIENT_OPERATIONS} from '../ops.mjs';
import {EngineError} from '../schema.mjs';

export const MAX_OUTPUT_CHARS = 200_000;
export const MAX_OPS = 200;

/** Fields shown or spoken to viewers. Every other string must look like an id, a name from a list or a hex colour. */
const FREE_TEXT = new Set(['text', 'title', 'goal', 'audience', 'tagline', 'cta', 'name', 'highlight', 'emphasis']);
const SAFE_TOKEN = /^[\w .#-]{0,80}$/;
const BANNED_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'file', 'path', 'url', 'uri', 'src', 'href']);
const ASSET_KEYS = new Set(['assetId', 'logoAssetId']);

const reject = (message) => { throw new EngineError('BRAIN_OUTPUT', message); };

const walk = (value, key, assets, depth) => {
  if (depth > 8) reject('arguments are nested too deeply');
  if (typeof value === 'string') {
    if (value.length > 2000) reject(`"${key}" is too long`);
    if (ASSET_KEYS.has(key) && !assets.has(value)) reject(`"${key}" names an asset that was not imported`);
    if (!FREE_TEXT.has(key) && !SAFE_TOKEN.test(value)) reject(`"${key}" may not hold paths, links or markup`);
  } else if (Array.isArray(value)) {
    for (const item of value) walk(item, key, assets, depth + 1);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (BANNED_KEYS.has(k)) reject(`field "${k}" is not allowed`);
      walk(v, k, assets, depth + 1);
    }
  } else if (typeof value === 'number' && !Number.isFinite(value)) reject(`"${key}" is not a finite number`);
};

/** Throws unless `ops` is safe and applies to `doc`. An empty list is allowed (a question or an explanation only). */
export const checkOps = (doc, ops, {transcripts = false} = {}) => {
  if (!Array.isArray(ops) || ops.length > MAX_OPS) reject(`ops must be a list of at most ${MAX_OPS}`);
  const assets = new Set(doc.assets.map((a) => a.id));
  for (const operation of ops) {
    if (!operation || typeof operation !== 'object' || Array.isArray(operation)) reject('each operation must be an object');
    const {op, ...args} = operation;
    if (!CLIENT_OPERATIONS.includes(op)) reject(`operation "${String(op).slice(0, 40)}" is not allowed`);
    // Transcripts are a record of what a person said; a model that never saw them may not rewrite them.
    if ((op === 'setTranscript' || op === 'updateTranscriptSegment') && !transcripts) reject(`${op} needs transcript consent`);
    walk(args, op, assets, 0);
  }
  if (ops.length) applyOps(doc, ops);
  return ops;
};

/** Parses a model reply into {ops, questions, explanation, confidence?}. */
export const parseReply = (doc, reply, options) => {
  if (typeof reply !== 'string' || reply.length > MAX_OUTPUT_CHARS) reject('the reply is missing or too long');
  let value;
  try { value = JSON.parse(reply.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { reject('the reply is not JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) reject('the reply must be a JSON object');
  const questions = Array.isArray(value.questions) ? value.questions.filter((q) => typeof q === 'string' && q.trim()).slice(0, 3).map((q) => q.slice(0, 300)) : [];
  const explanation = typeof value.explanation === 'string' ? value.explanation.slice(0, 2000) : '';
  const ops = checkOps(doc, value.ops ?? [], options);
  if (!ops.length && !questions.length && !explanation) reject('the reply holds no operations, question or explanation');
  const confidence = typeof value.confidence === 'number' && value.confidence >= 0 && value.confidence <= 1 ? value.confidence : undefined;
  return {ops, questions, explanation, ...(confidence === undefined ? {} : {confidence})};
};
