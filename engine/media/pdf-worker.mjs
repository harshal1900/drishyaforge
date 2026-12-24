// Runs as its own Node process, so a hostile or huge PDF costs only that process, which can be stopped. It reads one
// PDF with pdf.js from the "pdf" add-on and either draws its pages as PNGs or returns their words. The last line of its
// output is the result as JSON. Arguments: <pdf.js entry file> <file.pdf> <pages|text> <out folder> <max pages>.
import {readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const [entry, file, mode, outDir, limit] = process.argv.slice(2);
const warnings = new Set();
// pdf.js reports what it could not draw properly through the console; it is passed on, not hidden.
for (const name of ['log', 'info', 'warn', 'error']) console[name] = (...parts) => { if (warnings.size < 20) warnings.add(parts.join(' ').slice(0, 300)); };
const done = (result) => process.stdout.write(`\n${JSON.stringify({...result, warnings: [...warnings]})}\n`);

const LONGEST_SIDE = 1920;

try {
  const pdfjs = await import(pathToFileURL(entry).href);
  const home = path.resolve(path.dirname(entry), '../..');
  // pdf.js insists on a forward slash at the end, also on Windows.
  const task = pdfjs.getDocument({
    data: new Uint8Array(readFileSync(file)),
    cMapUrl: `${path.join(home, 'cmaps')}/`,
    standardFontDataUrl: `${path.join(home, 'standard_fonts')}/`,
    wasmUrl: `${path.join(home, 'wasm')}/`,
    iccUrl: `${path.join(home, 'iccs')}/`,
    enableXfa: false, useSystemFonts: false, maxImageSize: 50_000_000, verbosity: pdfjs.VerbosityLevel.WARNINGS,
  });
  const doc = await task.promise;
  if (doc.numPages > Number(limit)) done({error: 'TOO_MANY_PAGES', pages: doc.numPages});
  else {
    const pages = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      if (mode === 'text') {
        const {items} = await page.getTextContent();
        const lines = items.reduce((out, item) => {
          out[out.length - 1] += item.str ?? '';
          if (item.hasEOL) out.push('');
          return out;
        }, ['']);
        pages.push(lines.map((l) => l.trim()).filter(Boolean).slice(0, 200));
      } else {
        const natural = page.getViewport({scale: 1});
        const viewport = page.getViewport({scale: LONGEST_SIDE / Math.max(natural.width, natural.height)});
        const made = doc.canvasFactory.create(Math.max(1, Math.round(viewport.width)), Math.max(1, Math.round(viewport.height)));
        await page.render({canvas: made.canvas, canvasContext: made.context, viewport}).promise;
        const target = path.join(outDir, `page-${n}.png`);
        writeFileSync(target, made.canvas.toBuffer('image/png'));
        pages.push(target);
        doc.canvasFactory.destroy(made);
      }
      page.cleanup();
    }
    done({pages});
  }
  await task.destroy();
} catch (error) {
  done({error: error?.name === 'PasswordException' ? 'ENCRYPTED' : 'FAILED', message: String(error?.message ?? error).slice(0, 300)});
}
