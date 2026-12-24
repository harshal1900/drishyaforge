// Pictures of the pages of a PDF, through Poppler's pdftoppm as installed by the person (DRISHYAFORGE_PDFTOPPM).
// Nothing is bundled or searched for. A deck in another format is exported to PDF first. Arguments only, never a
// shell string. Mock tested only.
import {spawn} from 'node:child_process';
import {closeSync, existsSync, openSync, readdirSync, readSync, statSync} from 'node:fs';
import path from 'node:path';
import {INTAKE_LIMITS} from '../intake-slides.mjs';
import {EngineError} from '../schema.mjs';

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

/** Writes one PNG per page into the empty folder `outDir` and returns their paths in page order. */
export const renderPdfPages = async (file, outDir, {env = process.env, run = runTool, signal} = {}) => {
  const bin = env.DRISHYAFORGE_PDFTOPPM;
  if (run === runTool && !(bin && existsSync(bin))) throw new EngineError('UNAVAILABLE', 'set DRISHYAFORGE_PDFTOPPM to a pdftoppm you installed, or import a picture of each page yourself');
  const stat = statSync(file, {throwIfNoEntry: false});
  if (!stat?.isFile() || stat.size > INTAKE_LIMITS.bytes || path.extname(file).toLowerCase() !== '.pdf' || !isPdf(file)) {
    throw new EngineError('BAD_SOURCE', `give a PDF of at most ${INTAKE_LIMITS.bytes / 1024 ** 2} MB; export other presentations to PDF first`);
  }
  // One page more than the limit, so a longer deck is refused rather than cut short.
  await run(bin, ['-png', '-scale-to', '1920', '-l', String(INTAKE_LIMITS.slides + 1), path.resolve(file), path.join(outDir, 'page')], {signal});
  const number = (name) => Number(/-(\d+)\.png$/.exec(name)[1]);
  const pages = readdirSync(outDir).filter((n) => /^page-\d+\.png$/.test(n)).sort((a, b) => number(a) - number(b));
  if (!pages.length) throw new EngineError('TOOL_FAILED', 'no page pictures were written');
  if (pages.length > INTAKE_LIMITS.slides) throw new EngineError('BAD_SOURCE', `more than ${INTAKE_LIMITS.slides} pages`);
  return pages.map((n) => path.join(outDir, n));
};
