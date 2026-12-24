// Pictures of the pages of a presentation. PDF pages are drawn by Poppler's pdftoppm where the person named one
// (DRISHYAFORGE_PDFTOPPM), otherwise by the "pdf" add-on (pdfjs.mjs); DRISHYAFORGE_PDF_RENDERER names one outright.
// Other presentation formats are first made into a PDF by the person's LibreOffice (office.mjs). Nothing is bundled or
// searched for. Arguments only, never a shell string. Mock tested only.
import {spawn} from 'node:child_process';
import {closeSync, existsSync, mkdtempSync, openSync, readdirSync, readSync, rmSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {INTAKE_LIMITS} from '../intake-slides.mjs';
import {EngineError} from '../schema.mjs';
import {convertOffice, OFFICE_FORMATS} from './office.mjs';
import {pdfAddon, readWithPdfjs} from './pdfjs.mjs';

const runTool = (bin, args, {signal, timeoutMs = 600_000} = {}) => new Promise((resolve, reject) => {
  const child = spawn(bin, args, {stdio: ['ignore', 'ignore', 'pipe'], signal});
  // Timed here: spawn's own timer is not cleared when the program fails to start, and would hold the process open.
  const timer = setTimeout(() => child.kill(), timeoutMs);
  child.on('error', () => clearTimeout(timer)).on('close', () => clearTimeout(timer));
  let log = '';
  child.stderr.on('data', (d) => { log = (log + d).slice(-500); });
  child.on('error', (error) => reject(signal?.aborted ? error : new EngineError('TOOL_FAILED', `pdftoppm could not be started (${error.code})`)));
  child.on('close', (code) => (code === 0 ? resolve() : reject(new EngineError('TOOL_FAILED', `pdftoppm stopped: ${log.trim() || code}`))));
});

const isPdf = (file) => {
  const head = Buffer.alloc(5);
  const at = openSync(file, 'r');
  try { readSync(at, head, 0, 5, 0); } finally { closeSync(at); }
  return head.toString('latin1') === '%PDF-';
};

const INSTALL = 'install the PDF add-on (npm run setup -- --addon pdf) or set DRISHYAFORGE_PDFTOPPM to a pdftoppm you installed, or import a picture of each page yourself (docs/MEDIA_INTAKE.md)';

/** Which renderer is used, or a refusal. A renderer that was asked for and is not there is never replaced by another. */
export const pdfRenderer = (env = process.env) => {
  const asked = env.DRISHYAFORGE_PDF_RENDERER;
  if (asked && !['pdfjs', 'pdftoppm'].includes(asked)) throw new EngineError('BAD_REQUEST', 'DRISHYAFORGE_PDF_RENDERER must be pdfjs or pdftoppm');
  if (asked === 'pdftoppm' || (!asked && env.DRISHYAFORGE_PDFTOPPM)) {
    if (!env.DRISHYAFORGE_PDFTOPPM || !existsSync(env.DRISHYAFORGE_PDFTOPPM)) throw new EngineError('UNAVAILABLE', `DRISHYAFORGE_PDFTOPPM names no program; ${INSTALL}`);
    return 'pdftoppm';
  }
  if (!pdfAddon(env)) throw new EngineError('UNAVAILABLE', `no PDF renderer is set up; ${INSTALL}`);
  return 'pdfjs';
};

const sizeChecked = (file) => {
  const stat = statSync(file, {throwIfNoEntry: false});
  if (!stat?.isFile() || !stat.size || stat.size > INTAKE_LIMITS.bytes) throw new EngineError('BAD_SOURCE', `give a file of at most ${INTAKE_LIMITS.bytes / 1024 ** 2} MB`);
};

/**
 * Writes one PNG per page of a PDF into the empty folder `outDir` and returns their paths in page order. `run` stands in
 * for pdftoppm and `pdfjsRun` for the add-on's process in tests; `onWarning` hears what could not be drawn properly.
 */
export const renderPdfPages = async (file, outDir, {env = process.env, run, pdfjsRun, signal, onWarning} = {}) => {
  const renderer = run ? 'pdftoppm' : pdfjsRun ? 'pdfjs' : pdfRenderer(env);
  sizeChecked(file);
  if (!isPdf(file)) throw new EngineError('BAD_SOURCE', 'this is not a PDF; export the presentation to PDF first');
  if (renderer === 'pdfjs') {
    const {pages, warnings} = await readWithPdfjs(path.resolve(file), 'pages', {outDir, maxPages: INTAKE_LIMITS.slides, env, run: pdfjsRun, signal});
    for (const warning of warnings ?? []) onWarning?.(warning);
    return pages;
  }
  // One page more than allowed is asked for, so a longer deck is refused and not cut short unnoticed.
  await (run ?? runTool)(env.DRISHYAFORGE_PDFTOPPM, ['-png', '-r', '150', '-f', '1', '-l', String(INTAKE_LIMITS.slides + 1), path.resolve(file), path.join(outDir, 'page')], {signal});
  const number = (name) => Number(/-(\d+)\.png$/.exec(name)?.[1]);
  const pages = readdirSync(outDir).filter((name) => number(name) > 0).sort((a, b) => number(a) - number(b));
  if (!pages.length) throw new EngineError('TOOL_FAILED', 'no page was written');
  if (pages.length > INTAKE_LIMITS.slides) throw new EngineError('BAD_SOURCE', `more than ${INTAKE_LIMITS.slides} pages`);
  return pages.map((name) => path.join(outDir, name));
};

/** The same for any presentation: other formats become a PDF in a temporary folder first. */
export const renderPresentationPages = async (file, outDir, {officeRun, ...options} = {}) => {
  if (!OFFICE_FORMATS.includes(path.extname(file).toLowerCase())) return renderPdfPages(file, outDir, options);
  sizeChecked(file);
  // Refuse before LibreOffice runs when its PDF could not be drawn anyway.
  if (!options.run && !options.pdfjsRun) pdfRenderer(options.env);
  const work = mkdtempSync(path.join(tmpdir(), 'df-office-'));
  try {
    return await renderPdfPages(await convertOffice(file, work, {to: 'pdf', env: options.env, run: officeRun, signal: options.signal}), outDir, options);
  } finally {
    rmSync(work, {recursive: true, force: true});
  }
};
