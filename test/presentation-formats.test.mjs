// Renderer choice, the pdf add-on and LibreOffice conversion through stand-ins: no program or add-on runs.
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {deflateRawSync} from 'node:zlib';
import {createEngine} from '../engine/index.mjs';
import {readPresentation} from '../engine/intake-slides.mjs';
import {convertOffice} from '../engine/media/office.mjs';
import {pdfRenderer, renderPresentationPages} from '../engine/media/slide-pages.mjs';
import {addonManifest} from '../engine/addons.mjs';

const temp = (t) => { const dir = mkdtempSync(path.join(os.tmpdir(), 'df-deck-test-')); t.after(() => rmSync(dir, {recursive: true, force: true})); return dir; };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const NONE = (root) => ({DRISHYAFORGE_ADDONS: path.join(root, 'none')});

/** A stored zip holding one slide. */
const pptx = () => {
  const name = Buffer.from('ppt/slides/slide1.xml'), data = Buffer.from('<p:sp><p:ph type="title"/><a:p><a:t>Old deck</a:t></a:p></p:sp>'), packed = deflateRawSync(data);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(packed.length, 18); local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(packed.length, 20); central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 10); end.writeUInt32LE(30 + name.length + packed.length, 16);
  return Buffer.concat([local, name, packed, central, name, end]);
};

/** Stands in for soffice: writes what --convert-to asked for into --outdir. */
const office = (seen) => async (bin, args) => {
  seen.push(args);
  const to = args[args.indexOf('--convert-to') + 1];
  writeFileSync(path.join(args[args.indexOf('--outdir') + 1], `deck.${to}`), to === 'pdf' ? '%PDF-1.7\n' : pptx());
};

test('a renderer that was asked for is never replaced, and no renderer is refused with what to do', (t) => {
  const root = temp(t);
  assert.throws(() => pdfRenderer(NONE(root)), {code: 'UNAVAILABLE', message: /npm run setup -- --pdf/});
  assert.throws(() => pdfRenderer({...NONE(root), DRISHYAFORGE_PDFTOPPM: path.join(root, 'no')}), {code: 'UNAVAILABLE'});
  assert.throws(() => pdfRenderer({DRISHYAFORGE_PDF_RENDERER: 'mupdf'}), {code: 'BAD_REQUEST'});
  writeFileSync(path.join(root, 'pdftoppm'), '');
  assert.equal(pdfRenderer({DRISHYAFORGE_PDFTOPPM: path.join(root, 'pdftoppm')}), 'pdftoppm');
  const installed = path.join(root, 'addons', 'pdf', 'node_modules', 'pdfjs-dist', 'legacy', 'build');
  mkdirSync(installed, {recursive: true});
  writeFileSync(path.join(installed, 'pdf.mjs'), '');
  assert.equal(pdfRenderer({DRISHYAFORGE_ADDONS: path.join(root, 'addons')}), 'pdfjs');
  assert.throws(() => pdfRenderer({DRISHYAFORGE_ADDONS: path.join(root, 'addons'), DRISHYAFORGE_PDF_RENDERER: 'pdftoppm'}), {code: 'UNAVAILABLE'});
});

test('LibreOffice is given a copy, a fresh profile without macros, and its silence is a failure', async (t) => {
  const root = temp(t), file = path.join(root, '-odd name.ppt'), seen = [];
  writeFileSync(file, 'binary');
  await assert.rejects(convertOffice(file, path.join(root, 'w0'), {to: 'pdf', env: {}}), {code: 'UNAVAILABLE', message: /DRISHYAFORGE_SOFFICE/});
  const made = await convertOffice(file, path.join(root, 'w1'), {to: 'pptx', env: {}, run: office(seen)});
  assert.equal(path.basename(made), 'deck.pptx');
  assert.equal(path.basename(seen[0].at(-1)), 'deck.ppt');
  assert.ok(seen[0].includes('--headless') && seen[0].some((a) => a.startsWith('-env:UserInstallation=file:')));
  assert.match(readFileSync(path.join(root, 'w1', 'profile', 'user', 'registrymodifications.xcu'), 'utf8'), /DisableMacrosExecution/);
  await assert.rejects(convertOffice(file, path.join(root, 'w2'), {to: 'pdf', env: {}, run: async () => {}}), {code: 'TOOL_FAILED'});
});

test('an old or other-program deck is read and drawn through the converters, and not on a hosted service', async (t) => {
  const root = temp(t), file = path.join(root, 'talk.odp'), seen = [];
  writeFileSync(file, 'odp');
  const read = await readPresentation(file, {env: NONE(root), officeRun: office(seen)});
  assert.equal(read.slides[0].title, 'Old deck');
  assert.match(read.warnings[0], /LibreOffice/);
  await assert.rejects(readPresentation(file, {office: false, officeRun: office(seen)}), {code: 'BAD_SOURCE'});

  const pdfjsRun = async ([, , mode, outDir]) => {
    assert.equal(mode, 'pages');
    const page = path.join(outDir, 'page-1.png');
    writeFileSync(page, PNG);
    return {pages: [page], warnings: ['a font was substituted']};
  };
  const out = path.join(root, 'out');
  mkdirSync(out);
  const warnings = [];
  const pages = await renderPresentationPages(file, out, {env: NONE(root), officeRun: office(seen), pdfjsRun, onWarning: (w) => warnings.push(w)});
  assert.deepEqual([pages.length, warnings.length, existsSync(pages[0])], [1, 1, true]);

  const engine = createEngine({dir: path.join(root, 'projects'), deps: {env: NONE(root), officeRun: office(seen), pdfjsRun, inspect: async () => ({kind: 'image', width: 1920, height: 1080})}});
  const {id} = engine.createProject({name: 'Deck'});
  const imported = await engine.importSlidePages(id, file);
  assert.equal(imported.assetIds.length, 1);
  const plan = await engine.planSlides(id, {file, images: imported.assetIds});
  assert.equal(plan.format, 'odp');
  assert.equal(plan.mapping[0].assetId, imported.assetIds[0]);
});

test('words of a PDF come from the add-on where it is there, so composite fonts can be read', async (t) => {
  const root = temp(t), file = path.join(root, 'hi.pdf');
  writeFileSync(file, '%PDF-1.7\n<< /Subtype /Type0 >>');
  await assert.rejects(readPresentation(file, {env: NONE(root)}), {code: 'BAD_SOURCE'});
  const read = await readPresentation(file, {pdfjsRun: async () => ({pages: [['नमस्ते', 'पहला बिंदु']]})});
  assert.deepEqual(read.slides[0], {title: 'नमस्ते', points: ['पहला बिंदु'], notes: ''});
});

test('the add-on is pinned and locked, under licences that allow commercial use', () => {
  const lock = JSON.parse(readFileSync(path.join(addonManifest('pdf'), 'package-lock.json'), 'utf8'));
  const found = Object.entries(lock.packages).filter(([name]) => name);
  assert.ok(found.length);
  for (const [name, p] of found) assert.ok(['MIT', 'Apache-2.0'].includes(p.license), `${name}: ${p.license}`);
  for (const version of Object.values(lock.packages[''].dependencies)) assert.match(version, /^\d/);
});

test('setup installs the add-on into the workspace from its lockfile', async (t) => {
  const root = temp(t), ran = [];
  const {installAddon} = await import('../scripts/addon.mjs');
  const {planSetup} = await import('../scripts/lib/setup-plan.mjs');
  assert.ok(planSetup(['--pdf']).includes('node scripts/addon.mjs pdf'));
  const dir = installAddon('pdf', {env: {DRISHYAFORGE_ADDONS: root}, run: (command, cwd) => ran.push([command, cwd])});
  assert.deepEqual(ran, [['npm ci --no-audit --no-fund', path.join(root, 'pdf')]]);
  assert.ok(existsSync(path.join(dir, 'package-lock.json')));
  assert.throws(() => installAddon('nothing', {env: {DRISHYAFORGE_ADDONS: root}}), /no add-on/);
});
