// Custom templates are data only: a built-in builder to start from, plus validated metadata and look overrides.
// Register one in code, or put <id>.json in the workspace's templates/ folder.
import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import path from 'node:path';
import {workspaceDir} from '../../scripts/lib/workspace.mjs';
import {ANIMATIONS, EASINGS, EngineError, FORMATS, GENRES, ID, SHOT_ROLES, STYLES, TRANSITIONS} from '../schema.mjs';

const bad = (message) => { throw new EngineError('BAD_REQUEST', `template: ${message}`); };
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const only = (value, keys, what) => {
  if (!isObject(value)) bad(`${what} must be an object`);
  const extra = Object.keys(value).find((k) => !keys.includes(k));
  if (extra) bad(`unknown field "${what}.${extra}"`);
};
const text = (v, what, max) => { if (typeof v !== 'string' || !v.trim() || v.length > max) bad(`${what} needs 1 to ${max} characters`); };
const one = (v, list, what) => { if (!list.includes(v)) bad(`${what} must be one of: ${list.join(', ')}`); };
const number = (v, what, min, max) => { if (!Number.isFinite(v) || v < min || v > max) bad(`${what} must be from ${min} to ${max}`); };

const motion = (v, what) => {
  only(v, ['type', 'easing', 'seconds'], what);
  one(v.type, ANIMATIONS, `${what}.type`);
  if (v.easing !== undefined) one(v.easing, EASINGS, `${what}.easing`);
  if (v.seconds !== undefined) number(v.seconds, `${what}.seconds`, 0.05, 5);
};

const LOOK = {
  enter: motion,
  textEnter: motion,
  words: (v, what) => one(v, ['title', 'kinetic', 'callout'], what),
  transition: (v, what) => { only(v, ['type', 'seconds'], what); one(v.type, TRANSITIONS, `${what}.type`); number(v.seconds, `${what}.seconds`, 0, 3); },
  push: (v, what) => number(v, what, 1, 1.5),
  grade: (v, what) => { if (typeof v !== 'string' || !/^[a-z]{1,20}$/.test(v)) bad(`${what} must be a grade name`); },
  punch: (v, what) => { if (typeof v !== 'boolean') bad(`${what} must be true or false`); },
  particles: (v, what) => { if (typeof v !== 'boolean') bad(`${what} must be true or false`); },
};

/** Checks look overrides such as {transition: {type: 'wipe', seconds: 0.3}, push: 1.1}. */
export const checkOverrides = (overrides = {}) => {
  only(overrides, Object.keys(LOOK), 'overrides');
  for (const [key, value] of Object.entries(overrides)) LOOK[key](value, `overrides.${key}`);
  return structuredClone(overrides);
};

const FIELDS = ['id', 'name', 'base', 'genre', 'style', 'formats', 'needs', 'overrides', 'metadata'];

/** A complete custom template, or a BAD_REQUEST error. `builtIns` are the templates it may start from. */
export const checkTemplate = (definition, builtIns) => {
  only(definition, FIELDS, 'template');
  const {id, name, base} = definition;
  if (!ID.test(id ?? '')) bad('id must be letters, numbers, "-" or "_"');
  if (builtIns.some((t) => t.id === id)) bad(`"${id}" is a built-in template`);
  text(name, 'name', 80);
  const parent = builtIns.find((t) => t.id === base) ?? bad(`base must be one of: ${builtIns.map((t) => t.id).join(', ')}`);
  if (definition.genre !== undefined) one(definition.genre, GENRES, 'genre');
  if (definition.style !== undefined) one(definition.style, STYLES, 'style');
  if (definition.formats !== undefined) {
    if (!Array.isArray(definition.formats) || !definition.formats.length) bad('formats must be a list');
    for (const f of definition.formats) one(f, FORMATS, 'formats');
  }
  if (definition.needs !== undefined) {
    if (!Array.isArray(definition.needs) || definition.needs.length > 20) bad('needs must be a list of at most 20');
    for (const need of definition.needs) {
      only(need, ['role', 'kinds', 'required', 'description'], 'needs');
      one(need.role, [...SHOT_ROLES, 'presenter'], 'needs.role');
      if (!Array.isArray(need.kinds) || !need.kinds.every((k) => ['video', 'image', 'audio'].includes(k))) bad('needs.kinds must list video, image or audio');
      if (typeof need.required !== 'boolean') bad('needs.required must be true or false');
      text(need.description, 'needs.description', 200);
    }
  }
  const metadata = definition.metadata ?? {};
  only(metadata, ['description', 'author', 'version', 'tags'], 'metadata');
  for (const key of ['description', 'author', 'version']) if (metadata[key] !== undefined) text(metadata[key], `metadata.${key}`, 300);
  if (metadata.tags !== undefined && (!Array.isArray(metadata.tags) || metadata.tags.length > 20 || !metadata.tags.every((t) => typeof t === 'string' && t.length <= 40))) bad('metadata.tags must be up to 20 short words');
  return structuredClone({
    ...parent, ...definition, custom: true, metadata, overrides: checkOverrides(definition.overrides),
  });
};

const registered = new Map();

export const registerTemplate = (definition, builtIns) => {
  const template = checkTemplate(definition, builtIns);
  registered.set(template.id, template);
  return structuredClone(template);
};
export const unregisterTemplate = (id) => registered.delete(id);

/** Registered templates plus those in <workspace>/templates/. A broken file is reported, never guessed at. */
export const customTemplates = (builtIns, env = process.env) => {
  const found = new Map(registered), problems = [];
  const dir = path.join(workspaceDir(env), 'templates');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort().slice(0, 100) : [];
  for (const file of files) {
    try {
      const full = path.join(dir, file);
      if (statSync(full).size > 100_000) bad('the file is over 100 KB');
      const template = checkTemplate(JSON.parse(readFileSync(full, 'utf8')), builtIns);
      if (!found.has(template.id)) found.set(template.id, template);
    } catch (error) { problems.push({file, message: error.message}); }
  }
  return {templates: [...found.values()], problems};
};
