// The "pdf" add-on (pdf.js, Apache-2.0, with @napi-rs/canvas, MIT): pictures and words of PDF pages without a program
// installed on the computer. It is used only where the person installed it (addons/pdf).
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolveAddon} from '../addons.mjs';
import {EngineError} from '../schema.mjs';

const WORKER = fileURLToPath(new URL('./pdf-worker.mjs', import.meta.url));

export const pdfAddon = (env = process.env) => resolveAddon('pdf', 'pdfjs-dist/legacy/build/pdf.mjs', env);

const runWorker = (args, {signal, timeoutMs = 600_000} = {}) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ['--max-old-space-size=2048', WORKER, ...args], {stdio: ['ignore', 'pipe', 'pipe'], signal});
  const timer = setTimeout(() => child.kill(), timeoutMs);
  let out = '', log = '';
  child.stdout.on('data', (d) => { out = (out + d).slice(-4_000_000); });
  child.stderr.on('data', (d) => { log = (log + d).slice(-500); });
  child.on('error', (error) => { clearTimeout(timer); reject(error); });
  child.on('close', (code) => {
    clearTimeout(timer);
    if (signal?.aborted) return reject(new EngineError('CANCELLED', 'cancelled'));
    try {
      resolve(JSON.parse(out.trim().split('\n').at(-1)));
    } catch {
      reject(new EngineError('TOOL_FAILED', `the PDF could not be read (${log.trim() || `exit ${code}`})`));
    }
  });
});

/** `mode` "pages" writes PNGs into `outDir`; "text" returns lines per page. `run` stands in for the worker in tests. */
export const readWithPdfjs = async (file, mode, {outDir = '-', maxPages, env = process.env, run, signal} = {}) => {
  const entry = run ? 'pdf.mjs' : pdfAddon(env);
  if (!entry) throw new EngineError('UNAVAILABLE', 'the PDF add-on is not installed');
  const result = await (run ?? runWorker)([entry, file, mode, outDir, String(maxPages)], {signal});
  if (result.error === 'TOO_MANY_PAGES') throw new EngineError('BAD_SOURCE', `more than ${maxPages} pages`);
  if (result.error === 'ENCRYPTED') throw new EngineError('BAD_SOURCE', 'the PDF is encrypted; save an unprotected copy');
  if (result.error || !Array.isArray(result.pages) || !result.pages.length) throw new EngineError('TOOL_FAILED', `the PDF could not be read: ${result.message ?? 'no pages'}`);
  return result;
};
