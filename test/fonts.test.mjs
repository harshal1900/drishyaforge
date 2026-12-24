// The bundled fonts: which faces a text needs, what nothing can draw, and that a render carries them and refuses a
// final without them. The Latin, Indic and right-to-left faces are the installed packages; the CJK ones are stand-ins.
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {render} from '../engine/render/index.mjs';
import {emptyDocument} from '../engine/schema.mjs';
import {faces, fontStatus, installCjkFonts, planFonts, stageFonts, textsOf} from '../engine/fonts/index.mjs';
import {fontStack, withScripts} from '../engine/style.mjs';
import {family, fontFamily} from '../src/timeline/brand.ts';

const temp = (t) => { const d = mkdtempSync(path.join(tmpdir(), 'df-font-')); t.after(() => rmSync(d, {recursive: true, force: true})); return d; };
/** A CJK add-on of the right shape with empty font files. */
const standInCjk = (dir) => {
  for (const [name, range] of [['noto-sans-jp', 'U+3040-30ff,U+4e00-9fff'], ['noto-sans-kr', 'U+ac00-d7a3'], ['noto-sans-sc', 'U+4e00-9fff'], ['noto-sans-tc', 'U+4e00-9fff']]) {
    const pkg = path.join(dir, 'fonts-cjk/node_modules/@fontsource-variable', name);
    mkdirSync(path.join(pkg, 'files'), {recursive: true});
    writeFileSync(path.join(pkg, 'package.json'), `{"name":"@fontsource-variable/${name}"}`);
    writeFileSync(path.join(pkg, `files/${name}-0-wght-normal.woff2`), 'x');
    writeFileSync(path.join(pkg, 'wght.css'), `@font-face { font-weight: 100 900; src: url(./files/${name}-0-wght-normal.woff2) format('woff2-variations'); unicode-range: ${range}; }`);
  }
  writeFileSync(path.join(dir, 'fonts-cjk/package.json'), '{}');
};

test('each script gets its own bundled face and nothing else is loaded', (t) => {
  const env = {DRISHYAFORGE_ADDONS: temp(t)};
  const names = (text) => planFonts([text], {env}).faces.map((f) => path.basename(f.file));
  assert.deepEqual(names('Hello'), ['noto-sans-latin-wght-normal.woff2']);
  for (const [text, script] of [['नमस्ते', 'devanagari'], ['નમસ્તે', 'gujarati'], ['مرحبا', 'arabic'], ['שלום', 'hebrew']]) {
    const plan = planFonts([text], {env});
    assert.deepEqual(plan.missing, []);
    assert.ok(names(text).includes(`noto-sans-${script}-${script}-wght-normal.woff2`), script);
    assert.ok(!names(text).some((n) => n.startsWith(`noto-sans-${script}-latin`)), 'Latin keeps the chosen font');
  }
  assert.ok(names('Привет').includes('noto-sans-cyrillic-wght-normal.woff2'));
  assert.ok(faces('latin', env).every((f) => existsSync(f.file) && f.unicodeRange));
});

test('a script with no face is named, with what to do about it', (t) => {
  const env = {DRISHYAFORGE_ADDONS: temp(t)};
  assert.equal(fontStatus(env).cjk, false);
  const {missing} = planFonts(['こんにちは 世界 สวัสดี 🎉 — “quoted”'], {env});
  assert.deepEqual(missing.map((m) => m.script).sort(), ['Han', 'Hiragana', 'Thai']);
  assert.match(missing.find((m) => m.script === 'Han').remedy, /df fonts install/);
  assert.match(missing.find((m) => m.script === 'Thai').remedy, /brand\.font/);
  // A font the person supplied counts for what it has.
  assert.deepEqual(planFonts(['สวัสดี'], {env, extra: () => true}).missing, []);
});

test('the add-on covers Chinese, Japanese and Korean, the language choosing the Chinese characters', async (t) => {
  const env = {DRISHYAFORGE_ADDONS: temp(t)};
  let ran;
  await installCjkFonts({env, run: async (dir) => { ran = dir; standInCjk(env.DRISHYAFORGE_ADDONS); }});
  assert.equal(Object.keys(JSON.parse(readFileSync(path.join(ran, 'package.json'), 'utf8')).dependencies ?? {}).length, 0, 'the stand-in replaced the copy');
  const han = (text, language) => planFonts([text], {language, env}).faces.find((f) => f.family === 'DF Han')?.file;
  assert.match(han('世界', 'zh-CN'), /noto-sans-sc/);
  assert.match(han('世界', 'zh-TW'), /noto-sans-tc/);
  assert.match(han('世界です', 'en'), /noto-sans-jp/);
  assert.deepEqual(planFonts(['안녕하세요 世界 です'], {env}).missing, []);
  const out = temp(t);
  const staged = stageFonts(planFonts(['世界'], {env}).faces, out);
  assert.ok(staged.length && staged.every((f) => f.file.startsWith('fonts/') && existsSync(path.join(out, f.file))));
});

test('every text on screen is looked at, and the stacks put the script faces first and the person\'s font before all', () => {
  const doc = {brief: {brand: {tagline: 'tagline'}}, assets: [{id: 'f', kind: 'font'}], timeline: {scenes: [{layers: [{text: 'layer'}, {items: ['item']}, {legacy: {props: {a: [{b: 'deep'}]}}}], narration: [{text: 'spoken'}]}]}};
  assert.deepEqual(textsOf(doc, [{text: 'cue', speaker: 'who'}]), ['layer', 'item', 'deep', 'spoken', 'cue', 'who', 'tagline']);
  assert.match(withScripts(fontStack('arial')), /^'DF Noto Sans Devanagari'.*Arial.*'DF Noto Sans', sans-serif$/);
  assert.match(family('mono'), /'DF Noto Sans', monospace$/);
  assert.equal(family(undefined), undefined);
  assert.ok(fontFamily({...doc, brief: {brand: {font: 'f'}}}).startsWith("'df-brand', 'DF Noto Sans Devanagari'"));
});

test('a render carries the faces its text needs, and a final render is refused without them', async (t) => {
  const dir = temp(t);
  const env = {DRISHYAFORGE_ADDONS: temp(t)};
  const layer = {id: 'h', type: 'title', text: 'नमस्ते'};
  const doc = {...emptyDocument({}), timeline: {fps: 25, scenes: [{id: 'a', duration: 2, layers: [layer], narration: []}]}};
  const drawn = [];
  const deps = {
    env, engineHash: () => 'engine', creditsFor: () => 'credits\n',
    ffmpeg: async (args) => { if (args.at(-1) !== '-') writeFileSync(args.at(-1), 'made'); return {stderr: ''}; },
    createRenderer: async ({publicDir}) => ({
      picture: async ({output, props}) => { drawn.push(props); assert.ok(props.fonts.every((f) => existsSync(path.join(publicDir, f.file)))); writeFileSync(output, 'segment'); },
      still: async ({output}) => writeFileSync(output, 'still'), close: async () => {},
    }),
  };
  const run = (quality, out) => render({projectDir: dir, doc, formats: ['landscape'], quality, outDir: path.join(dir, out)}, deps);
  await run('final', 'one');
  assert.ok(drawn[0].fonts.some((f) => f.family === 'DF Noto Sans Devanagari'));
  layer.text = '世界';
  await assert.rejects(run('final', 'two'), {code: 'FONT_MISSING', message: /df fonts install/});
  assert.equal(drawn.length, 1);
  await run('preview', 'three');
  assert.match(readFileSync(path.join(dir, 'three/manifest.json'), 'utf8'), /FONT_MISSING/);
});
