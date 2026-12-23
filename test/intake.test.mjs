// Tiny hand-built documents; no media is read or made.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {deflateRawSync, deflateSync} from 'node:zlib';
import {planCapture, planFromCapture} from '../engine/intake-capture.mjs';
import {planSlides, readPresentation} from '../engine/intake-slides.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const zip = (files) => {
  const locals = [], central = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text)), n = Buffer.from(name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(n.length, 26);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt16LE(n.length, 28); entry.writeUInt32LE(at, 42);
    locals.push(local, n, data); central.push(entry, n); at += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, dir, end]);
};

const save = (t, name, data) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'df-intake-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  writeFileSync(path.join(dir, name), data);
  return path.join(dir, name);
};

const shape = (type, text) => `<p:sp><p:nvPr><p:ph type="${type}"/></p:nvPr><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:sp>`;

test('pptx slides and notes map to editable scenes', async (t) => {
  const file = save(t, 'deck.pptx', zip({
    'ppt/slides/slide1.xml': shape('title', 'Flour &amp; water') + shape('body', 'Mix slowly'),
    'ppt/slides/_rels/slide1.xml.rels': '<Relationship Id="r1" Target="../notesSlides/notesSlide1.xml"/>',
    'ppt/notesSlides/notesSlide1.xml': shape('body', 'We begin with two ingredients.'),
  }));
  const {slides} = await readPresentation(file);
  assert.deepEqual(slides, [{title: 'Flour & water', points: ['Mix slowly'], notes: 'We begin with two ingredients.'}]);
  const plan = planSlides(emptyDocument(), {slides});
  assert.equal(plan.mapping[0].slide, 1);
  assert.equal(plan.ops[0].scene.narration[0].text, 'We begin with two ingredients.');
});

test('simple pdf text is read; hostile or unsupported files are refused with a manual route', async (t) => {
  const stream = deflateSync(Buffer.from('BT /F1 12 Tf (Opening \\(day\\)) Tj T* [(Fresh) -250 (bread)] TJ ET'));
  const pdf = Buffer.concat([Buffer.from('%PDF-1.5\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] >> endobj\n3 0 obj << /Type /Page /Contents 4 0 R >> endobj\n4 0 obj << /Filter /FlateDecode >>\nstream\n'), stream, Buffer.from('\nendstream endobj\n')]);
  const {slides} = await readPresentation(save(t, 'a.pdf', pdf));
  assert.deepEqual([slides[0].title, slides[0].points], ['Opening (day)', ['Fresh bread']]);
  await assert.rejects(readPresentation(save(t, 'b.pdf', '%PDF-1.7 /Encrypt 1 0 R')), /encrypted.*outline/);
  await assert.rejects(readPresentation(save(t, 'c.pptx', zip({'ppt/slides/slide1.xml': '<!DOCTYPE x>'}))), /entities/);
  await assert.rejects(readPresentation(save(t, 'd.pptx', zip({'ppt/slides/slide1.xml': 'a'.repeat(5 * 1024 ** 2)}))), /expands too far/);
  await assert.rejects(readPresentation(save(t, 'e.key', 'x')), /not supported/);
  const outline = await readPresentation(save(t, 'f.md', '# One\n- point\nNotes: say this\n# Two\n'));
  assert.equal(outline.slides.length, 2);
});

test('capture settings hold only listed steps and no output is invented', () => {
  const plan = planCapture({episode: 'demo', url: 'http://localhost:4173/', scenarios: [{name: 'main', steps: [{click: '#go', shot: 'after', says: 'Press go.'}]}], terminal: [{command: 'npm test'}]});
  assert.ok(!('server' in plan.config));
  assert.equal(plan.terminal[0].output, undefined);
  assert.ok(plan.needs.some((n) => n.kind === 'terminal-output'));
  assert.throws(() => planCapture({episode: 'demo', url: 'https://example.com/', scenarios: [{name: 'a', steps: [{shot: 's'}]}]}), /allow/);
  assert.throws(() => planCapture({episode: 'demo', url: 'http://localhost/', scenarios: [{name: 'a', steps: [{evaluate: 'x'}]}]}), /not allowed/);

  const doc = emptyDocument();
  doc.assets = [{id: 'img', kind: 'image', file: 'sources/a.png'}];
  const manifest = {scenarios: {main: {screenshots: [{name: 'after', file: 'screenshots/main-after.png', boxes: {go: {x: 0.1, y: 0.1, w: 0.2, h: 0.1}}}, {name: 'lost', file: 'screenshots/main-lost.png'}]}}};
  const made = planFromCapture(doc, {manifest, assets: {'screenshots/main-after.png': 'img'}, captions: plan.captions});
  assert.equal(made.ops.length, 1);
  assert.equal(made.ops[0].scene.layers[0].zoom[1].scale, 2);
  assert.equal(made.missing.length, 1);
});

test('a crafted pdf cannot stall the reader', async (t) => {
  // Both took minutes when the search for references was quadratic.
  for (const body of ['/Contents ['.repeat(40_000), `/Contents [${'1'.repeat(400_000)}]`]) {
    const file = save(t, 'slow.pdf', `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page ${body}>>endobj\n`);
    const started = Date.now();
    await assert.rejects(readPresentation(file), {code: 'BAD_SOURCE'});
    assert.ok(Date.now() - started < 3000);
  }
});
