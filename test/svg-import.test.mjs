// Hostile and ordinary SVG through the cleaner and the import path. Text files only; no media, no network.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {sanitizeSvg} from '../engine/assets/svg.mjs';
import {createEngine} from '../engine/index.mjs';
import {probe} from '../engine/media/probe.mjs';

const svg = (inner, attributes = 'viewBox="0 0 10 10"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${inner}</svg>`;
const clean = (text) => sanitizeSvg(text).data.toString();
const refused = (text) => assert.throws(() => sanitizeSvg(text), {code: 'BAD_MEDIA'}, text.slice(0, 120));

test('scripts, handlers, outside references, unsafe CSS and entities are refused', () => {
  for (const inner of [
    '<script>alert(1)</script>', '<SCRIPT/>', '<svg:script/>', '<foreignObject/>', '<style>@import "x";</style>', '<image href="#a"/>', '<a href="#a"/>',
    '<set attributeName="href" to="x"/>', '<animate/>', '<rect onload="alert(1)"/>', '<rect ONCLICK="x"/>',
    '<use href="https://evil.example/a.svg#x"/>', '<use xlink:href="data:image/svg+xml,x"/>', '<use href="javascript:alert(1)"/>', '<use href="&#106;avascript:x"/>',
    '<rect fill="url(https://evil.example/x)"/>', '<rect fill="url(#a) url(//evil.example)"/>', '<rect style="fill:url(//evil.example)"/>',
    '<rect style="background-image:x"/>', '<rect style="fill:u\\72l(x)"/>', '<rect fill="ur/**/l(x)"/>', '<rect filter="url(#a)"/>', '<svg/>',
    '<text>&custom;</text>', '<text><![CDATA[x]]></text>', '<?xml-stylesheet href="x"?>', '<rect id="a"/><rect id="a"/>', '<rect></circle>',
  ]) refused(svg(inner));
  refused('<!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;">]>' + svg('<text>&b;</text>'));
  refused('<!DOCTYPE svg SYSTEM "http://evil.example/x.dtd">' + svg(''));
  refused('<html></html>');
  refused(svg('') + svg(''));
  assert.throws(() => sanitizeSvg(Buffer.from(svg(''), 'utf16le')), {code: 'BAD_MEDIA'});
});

test('size, depth, count and use expansion are bounded', () => {
  refused(svg(' '.repeat(600_000)));
  refused(svg('<g>'.repeat(40) + '</g>'.repeat(40)));
  refused(svg('<rect/>'.repeat(5001)));
  refused(svg('<g id="a"><rect/></g><g id="b"><use href="#a"/></g><use href="#b"/>'));
  refused(svg('<g id="a"><use href="#a"/></g>'));
  refused(svg(`<g id="a">${'<rect/>'.repeat(500)}</g>${'<use href="#a"/>'.repeat(100)}`));
  refused(svg('', 'width="100000" height="100000"'));
  refused(svg('', ''));
});

test('an ordinary drawing is rewritten, editor data dropped, and cleaning again changes nothing', () => {
  const made = clean(`<?xml version="1.0" encoding="UTF-8"?>\n<!-- made by hand -->\n${svg('<metadata><x:y xmlns:x="u">z</x:y></metadata><sodipodi:namedview/><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><rect class="c" width="4" height="4" fill="url(#g)" style="stroke: #000; opacity:0.5"/><path id="p" d="M0 0L1-1z"/><use xlink:href="#p"/><text x="1" y="2" font-family="\'Inter\', sans-serif">A &amp; B &lt;script&gt;</text>', 'xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 20 10"')}`);
  assert.match(made, /width="20" height="10"/);
  assert.match(made, /<use href="#p"\/>/);
  assert.match(made, /A &amp; B &lt;script&gt;/);
  assert.doesNotMatch(made, /metadata|sodipodi|class|<!--|<\?xml/);
  assert.equal(clean(made), made);
});

test('import stores only the cleaned file, and the probe refuses any other', async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'df-svg-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const engine = createEngine({dir: path.join(dir, 'projects')});
  const {id} = engine.createProject({name: 'p'});
  const file = path.join(dir, 'logo.svg');
  writeFileSync(file, `<!-- note -->${svg('<rect width="1" height="1"/>')}`);
  await assert.rejects(probe(file), {code: 'BAD_MEDIA'});
  const {asset} = await engine.importAsset(id, file, {rights: {status: 'owned'}});
  assert.deepEqual([asset.kind, asset.width, asset.height], ['image', 10, 10]);
  const stored = readFileSync(path.join(engine.projectDir(id), asset.file));
  assert.equal(stored.length, asset.bytes);
  assert.ok(!stored.includes('note'));
  writeFileSync(file, svg('<script/>'));
  await assert.rejects(engine.importAsset(id, file), {code: 'BAD_MEDIA'});
});
