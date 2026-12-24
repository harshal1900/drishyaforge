// Text widths for layout reports outside a browser, from the font files' own metrics (fontkit, with shaping). The
// project's font is used where it has the characters; otherwise the bundled Noto faces, which stand in for system
// fonts Node cannot read. The picture itself is measured in the browser (src/timeline/measure.ts).
import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {textWidth} from '../text-break.mjs';
import {faces} from './index.mjs';

const ORDER = ['latin', 'devanagari', 'gujarati', 'arabic', 'hebrew', 'sc', 'jp', 'kr', 'tc'];
const opened = new Map();
let fontkit;
/** Loaded on first use; a copy without its dependencies measures by estimate. */
const reader = () => {
  if (fontkit === undefined) {
    try { fontkit = createRequire(import.meta.url)('fontkit'); } catch { fontkit = null; }
  }
  return fontkit;
};
const open = (file) => {
  if (!opened.has(file)) opened.set(file, reader().create(readFileSync(file)));
  return opened.get(file);
};
const varied = new Map();
/** The font at `weight`, or as it comes when it has no weight axis. */
const at = (file, weight) => {
  const key = `${weight}|${file}`;
  if (!varied.has(key)) {
    const font = open(file);
    varied.set(key, font.variationAxes?.wght ? font.getVariation({wght: weight}) : font);
  }
  return varied.get(key);
};

/** `(weight) => (text) => ems`. */
export const fontMeasure = ({env = process.env, brandFile} = {}) => {
  let brand;
  if (brandFile && existsSync(brandFile)) {
    try { brand = open(brandFile); } catch { /* an unreadable font is measured as the bundled one */ }
  }
  const list = ORDER.flatMap((id) => faces(id, env));
  const chosen = new Map();
  const faceFor = (code) => {
    if (brand?.hasGlyphForCodePoint(code)) return brandFile;
    if (!chosen.has(code)) chosen.set(code, list.find((f) => f.ranges.some(([a, b]) => code >= a && code <= b))?.file);
    return chosen.get(code);
  };
  return (weight = 400) => {
    const seen = new Map();
    return (text) => {
      let width = seen.get(text);
      if (width !== undefined) return width;
      width = 0;
      const runs = [];
      for (const char of text) {
        const last = runs.at(-1);
        // Marks and joiners stay with the letter before, so it is shaped with them.
        const file = last && /[\p{M}\p{Cf}]/u.test(char) ? last.file : faceFor(char.codePointAt(0));
        if (last && last.file === file) last.text += char; else runs.push({file, text: char});
      }
      for (const run of runs) {
        let measured;
        if (run.file) {
          try {
            const font = at(run.file, weight);
            measured = font.layout(run.text).advanceWidth / font.unitsPerEm;
          } catch { /* estimated below */ }
        }
        width += measured ?? textWidth(run.text) * 0.56;
      }
      seen.set(text, width);
      return width;
    };
  };
};
