// The bundled fonts (all SIL OFL 1.1): which faces a video's text needs, and what nothing can draw. Latin, Devanagari,
// Gujarati, Arabic and Hebrew come with the engine; Chinese, Japanese and Korean are the fonts-cjk add-on. A face is a
// subset file with a unicode range, so only the files a video uses are copied into its render.
import {copyFileSync, existsSync, mkdirSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {installAddon} from '../addon-install.mjs';
import {resolveAddon} from '../addons.mjs';

export const CJK_ADDON = 'fonts-cjk';
const PACKAGES = {
  latin: {family: 'DF Noto Sans', name: 'noto-sans'},
  devanagari: {family: 'DF Noto Sans Devanagari', name: 'noto-sans-devanagari'},
  gujarati: {family: 'DF Noto Sans Gujarati', name: 'noto-sans-gujarati'},
  arabic: {family: 'DF Noto Sans Arabic', name: 'noto-sans-arabic'},
  hebrew: {family: 'DF Noto Sans Hebrew', name: 'noto-sans-hebrew'},
  jp: {family: 'DF Noto Sans JP', name: 'noto-sans-jp', addon: CJK_ADDON},
  kr: {family: 'DF Noto Sans KR', name: 'noto-sans-kr', addon: CJK_ADDON},
  sc: {family: 'DF Noto Sans SC', name: 'noto-sans-sc', addon: CJK_ADDON},
  tc: {family: 'DF Noto Sans TC', name: 'noto-sans-tc', addon: CJK_ADDON},
};

const require = createRequire(import.meta.url);
const packageDir = (id, env) => {
  const {name, addon} = PACKAGES[id];
  const request = `@fontsource-variable/${name}/package.json`;
  try {
    const found = addon ? resolveAddon(addon, request, env) : require.resolve(request);
    return found ? path.dirname(found) : null;
  } catch { return null; }
};

const ranges = (text) => text.split(',').map((part) => {
  const [a, b] = part.trim().replace(/^u\+/i, '').split('-');
  return [parseInt(a, 16), parseInt(b ?? a, 16)];
});
const read = new Map();
/** The faces of one package: {file, weight, unicodeRange, ranges, subset}. Empty when it is not installed. */
export const faces = (id, env = process.env) => {
  const dir = packageDir(id, env);
  if (!dir) return [];
  if (!read.has(dir)) {
    const css = readFileSync(path.join(dir, 'wght.css'), 'utf8');
    read.set(dir, [...css.matchAll(/@font-face\s*{([^}]*)}/g)].flatMap(([, block]) => {
      const url = /url\(\.\/(files\/[\w.\[\]-]+\.woff2)\)/.exec(block)?.[1];
      const unicodeRange = /unicode-range:\s*([^;]+);/.exec(block)?.[1].trim();
      if (!url || !unicodeRange) return [];
      const file = path.join(dir, url);
      return [{file, unicodeRange, ranges: ranges(unicodeRange), weight: /font-weight:\s*([\d ]+);/.exec(block)?.[1], subset: path.basename(url).replace(`${PACKAGES[id].name}-`, '').replace(/-wght-normal\.woff2$/, '')}];
    }));
  }
  return read.get(dir);
};

/** Which bundled fonts are present. */
export const fontStatus = (env = process.env) => {
  const installed = Object.fromEntries(Object.keys(PACKAGES).map((id) => [id, !!packageDir(id, env)]));
  const cjk = ['jp', 'kr', 'sc', 'tc'].every((id) => installed[id]);
  return {installed, cjk, ...(cjk ? {} : {remedy: 'Chinese, Japanese and Korean need the add-on: df fonts install'})};
};
export const installCjkFonts = async (options = {}) => {
  await installAddon(CJK_ADDON, options);
  return fontStatus(options.env);
};

// Characters that must come from a font: letters, their marks and digits. Punctuation and emoji are left to the system.
const NEEDS_FONT = /[\p{L}\p{M}\p{Nd}]/u;
const SCRIPTS = ['Latin', 'Greek', 'Cyrillic', 'Devanagari', 'Gujarati', 'Arabic', 'Hebrew', 'Han', 'Hiragana', 'Katakana', 'Hangul', 'Bengali', 'Gurmukhi', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Oriya', 'Sinhala', 'Thai', 'Lao', 'Myanmar', 'Khmer', 'Tibetan', 'Georgian', 'Armenian', 'Ethiopic']
  .map((name) => [name, new RegExp(`\\p{Script=${name}}`, 'u')]);
export const scriptOf = (char) => SCRIPTS.find(([, re]) => re.test(char))?.[0] ?? (/\p{M}|\p{Nd}/u.test(char) ? null : 'other');

const covers = (face, code) => face.ranges.some(([a, b]) => code >= a && code <= b);

const strings = (value, out, depth = 0) => {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object' && depth < 8) for (const v of Object.values(value)) strings(v, out, depth + 1);
  return out;
};
/** Everything a video puts on screen as type. `cues` are its captions. */
export const textsOf = (doc, cues = []) => {
  const brand = doc.brief?.brand ?? {};
  return [
    ...doc.timeline.scenes.flatMap((s) => (s.layers ?? []).flatMap((l) => [l.text, ...(Array.isArray(l.items) ? l.items : []), ...strings(l.legacy?.props, [])])),
    ...doc.timeline.scenes.flatMap((s) => (s.narration ?? []).map((n) => n.text)),
    ...cues.flatMap((c) => [c.text, c.speaker]),
    brand.name, brand.tagline, brand.cta,
  ].filter((t) => typeof t === 'string');
};

/**
 * `{faces, missing}` for some text. `faces` are [{family, file, weight, unicodeRange}] to load; `missing` are the
 * scripts no installed face covers, [{script, sample, remedy}]. `extra(codePoint)` answers for a font the person
 * supplied with the project.
 */
export const planFonts = (texts, {language = 'en', env = process.env, extra} = {}) => {
  const all = texts.join('\n');
  const used = new Set([...all].map((c) => c.codePointAt(0)));
  const lang = String(language).toLowerCase();
  const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(all), hangul = /\p{Script=Hangul}/u.test(all);
  // Chinese characters are drawn differently by language, so the video's language picks the face for them.
  const han = /^zh[-_](tw|hk|mo|hant)/.test(lang) ? 'tc' : /^zh/.test(lang) ? 'sc' : /^ja/.test(lang) || kana ? 'jp' : /^ko/.test(lang) || hangul ? 'kr' : 'sc';
  // The script's own font before Noto Sans, which also has some of them.
  const order = [...new Set(['devanagari', 'gujarati', 'arabic', 'hebrew', 'latin', han, ...(kana ? ['jp'] : []), ...(hangul ? ['kr'] : []), 'sc', 'tc', 'jp', 'kr'])];
  const chosen = [];
  const covered = new Set();
  for (const id of order) {
    const list = faces(id, env);
    for (const face of list) {
      // A script font's Latin files are left out: Latin text keeps the chosen font, with Noto Sans behind it.
      if (id !== 'latin' && /^(latin|cyrillic|vietnamese)/.test(face.subset)) continue;
      const wanted = [...used].filter((code) => !covered.has(code) && covers(face, code));
      // Basic Latin is always loaded, as the last fallback on a machine with none of the chosen system fonts.
      const needed = wanted.some((code) => (code > (id === 'latin' ? 0x7f : 0x2ff) && NEEDS_FONT.test(String.fromCodePoint(code)))
        // CJK punctuation and fullwidth forms may sit in a subset of their own.
        || (PACKAGES[id].addon && code >= 0x3000 && code < 0x10000));
      if (!needed && !(id === 'latin' && face.subset === 'latin')) continue;
      for (const code of wanted) covered.add(code);
      const family = id === han ? 'DF Han' : PACKAGES[id].family;
      chosen.push({family, file: face.file, weight: face.weight, unicodeRange: face.unicodeRange});
    }
  }
  const lacking = new Map();
  for (const code of used) {
    const char = String.fromCodePoint(code);
    if (covered.has(code) || code < 0x250 || !NEEDS_FONT.test(char) || extra?.(code)) continue;
    // Joiners, variation selectors and combining marks of no script are part of the character before.
    const script = scriptOf(char);
    if (!script) continue;
    lacking.set(script, (lacking.get(script) ?? '') + char);
  }
  const cjk = ['Han', 'Hiragana', 'Katakana', 'Hangul'];
  return {
    faces: chosen,
    missing: [...lacking].map(([script, chars]) => ({
      script, sample: [...chars].slice(0, 8).join(''),
      remedy: cjk.includes(script) && !fontStatus(env).cjk ? 'install the Chinese, Japanese and Korean fonts: df fonts install' : 'import a font that covers it and set brand.font, or change the text',
    })),
  };
};

/** Whether the project's own font file has a character, or null when there is none to ask. */
export const brandCoverage = async (file) => {
  if (!file || !existsSync(file)) return undefined;
  const fontkit = await import('fontkit');
  try {
    const font = (fontkit.create ?? fontkit.default.create)(readFileSync(file));
    return (code) => font.hasGlyphForCodePoint(code);
  } catch { return undefined; }
};

/** Copies the planned faces into a render's public folder; answers the composition's `fonts`. */
export const stageFonts = (planned, stageDir) => {
  if (planned.length) mkdirSync(path.join(stageDir, 'fonts'), {recursive: true});
  return planned.map(({file, ...face}) => {
    const name = `fonts/${path.basename(file)}`;
    copyFileSync(file, path.join(stageDir, name));
    return {...face, file: name};
  });
};
