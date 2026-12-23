// What an editor tells the planner: the selection, the playhead and earlier requests. Untrusted like any input.
import {EngineError, ID} from '../schema.mjs';

const SELECTION = ['sceneId', 'layerId', 'assetId', 'narrationId'];
export const MAX_HISTORY = 20;
const bad = (message) => { throw new EngineError('BAD_REQUEST', `context: ${message}`); };
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A clean copy of {selection?, playheadSeconds?, history?}, or undefined when there is nothing in it. */
export const editorContext = (value) => {
  if (value === undefined || value === null) return undefined;
  if (!isObject(value)) bad('must be an object');
  const extra = Object.keys(value).find((k) => !['selection', 'playheadSeconds', 'history'].includes(k));
  if (extra) bad(`unknown field "${extra}"`);
  const out = {};
  if (value.selection !== undefined) {
    if (!isObject(value.selection)) bad('selection must be an object');
    for (const [k, v] of Object.entries(value.selection)) {
      if (!SELECTION.includes(k)) bad(`unknown selection field "${k}"`);
      if (v === undefined || v === null) continue;
      if (typeof v !== 'string' || !ID.test(v)) bad(`selection.${k} must be an id`);
      (out.selection ??= {})[k] = v;
    }
  }
  if (value.playheadSeconds !== undefined) {
    if (!Number.isFinite(value.playheadSeconds) || value.playheadSeconds < 0) bad('playheadSeconds must be a number of at least 0');
    out.playheadSeconds = value.playheadSeconds;
  }
  if (value.history !== undefined) {
    if (!Array.isArray(value.history) || !value.history.every((h) => typeof h === 'string')) bad('history must be a list of earlier requests');
    // Only the most recent matter, and each is capped.
    out.history = value.history.slice(-MAX_HISTORY).map((h) => h.slice(0, 500));
  }
  return Object.keys(out).length ? out : undefined;
};
