// PDF page pictures through a fake pdftoppm: no program runs.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createEngine} from '../engine/index.mjs';
import {renderPdfPages} from '../engine/media/slide-pages.mjs';

const temp = (t) => { const dir = mkdtempSync(path.join(os.tmpdir(), 'df-pages-test-')); t.after(() => rmSync(dir, {recursive: true, force: true})); return dir; };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

test('pages of a PDF become picture assets in page order, ready for the slide plan', async (t) => {
  const root = temp(t), file = path.join(root, 'deck.pdf');
  writeFileSync(file, '%PDF-1.7\n');
  const run = async (bin, args) => { for (const n of [10, 2]) writeFileSync(`${args.at(-1)}-${n}.png`, Buffer.concat([PNG, Buffer.from([n])])); };
  const engine = createEngine({dir: path.join(root, 'projects'), deps: {env: {DRISHYAFORGE_PDFTOPPM: 'pdftoppm'}, pdfRun: run, inspect: async () => ({kind: 'image', width: 1920, height: 1080})}});
  const {id} = engine.createProject({name: 'Deck'});
  const {assetIds} = await engine.importSlidePages(id, file);
  const plan = await engine.planSlides(id, {slides: [{title: 'One'}, {title: 'Two'}], images: assetIds});
  assert.deepEqual(plan.mapping.map((m) => m.assetId), assetIds);
  assert.equal(assetIds.length, 2);
});

test('page rendering refuses without the program, another format or too many pages', async (t) => {
  const root = temp(t), file = path.join(root, 'deck.pdf');
  writeFileSync(file, 'not a pdf');
  await assert.rejects(renderPdfPages(file, root, {env: {DRISHYAFORGE_ADDONS: path.join(root, 'none')}}), {code: 'UNAVAILABLE'});
  await assert.rejects(renderPdfPages(file, root, {env: {}, run: async () => {}}), {code: 'BAD_SOURCE'});
  writeFileSync(file, '%PDF-1.7\n');
  const many = async (bin, args) => { for (let n = 1; n <= 101; n++) writeFileSync(`${args.at(-1)}-${n}.png`, PNG); };
  await assert.rejects(renderPdfPages(file, root, {env: {}, run: many}), {code: 'BAD_SOURCE'});
});
