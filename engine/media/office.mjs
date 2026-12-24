// Presentation formats other programs write (.ppt, .odp, Keynote ...), converted by the LibreOffice the person
// installed (DRISHYAFORGE_SOFFICE; MPL-2.0, not bundled). It runs headless with a fresh profile that refuses macros,
// on a copy of the file in a temporary folder. Arguments only, never a shell string. Mock tested only.
import {spawn} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {EngineError} from '../schema.mjs';

/** These need converting before their words can be read; every office format needs converting before it can be drawn. */
export const NEEDS_OFFICE = ['.ppt', '.pps', '.odp', '.key'];
export const OFFICE_FORMATS = ['.pptx', '.pptm', '.ppsx', '.potx', ...NEEDS_OFFICE];

const SECURITY = '/org.openoffice.Office.Common/Security/Scripting';
const setting = (name, value) => `<item oor:path="${SECURITY}"><prop oor:name="${name}" oor:op="fuse"><value>${value}</value></prop></item>`;
const PROFILE = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
${setting('MacroSecurityLevel', 3)}
${setting('DisableMacrosExecution', true)}
${setting('BlockUntrustedRefererLinks', true)}
</oor:items>
`;

const runTool = (bin, args, {signal, timeoutMs = 300_000} = {}) => new Promise((resolve, reject) => {
  const child = spawn(bin, args, {stdio: ['ignore', 'pipe', 'pipe'], signal});
  const timer = setTimeout(() => child.kill(), timeoutMs);
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { log = (log + d).slice(-500); });
  child.on('error', (error) => { clearTimeout(timer); reject(signal?.aborted ? error : new EngineError('TOOL_FAILED', `LibreOffice could not be started (${error.code})`)); });
  child.on('close', (code) => { clearTimeout(timer); return code === 0 ? resolve() : reject(new EngineError('TOOL_FAILED', `LibreOffice stopped: ${log.trim() || code}`)); });
});

/** A `to` ("pdf" or "pptx") copy of `file` inside the empty folder `workDir`; returns its path. */
export const convertOffice = async (file, workDir, {to, env = process.env, run, signal} = {}) => {
  const extension = path.extname(file).toLowerCase();
  if (!OFFICE_FORMATS.includes(extension)) throw new EngineError('BAD_SOURCE', `${extension || 'this file type'} is not a presentation format`);
  const bin = env.DRISHYAFORGE_SOFFICE;
  if (!run && !(bin && existsSync(bin))) {
    throw new EngineError('UNAVAILABLE', `reading ${extension} is not supported without LibreOffice: install it and set DRISHYAFORGE_SOFFICE to its soffice program, or export the deck to ${to === 'pdf' ? 'PDF' : 'PPTX'} yourself (docs/MEDIA_INTAKE.md)`);
  }
  if (!statSync(file, {throwIfNoEntry: false})?.isFile()) throw new EngineError('BAD_SOURCE', 'there is no such file');
  const profile = path.join(workDir, 'profile'), made = path.join(workDir, 'converted');
  mkdirSync(path.join(profile, 'user'), {recursive: true});
  mkdirSync(made, {recursive: true});
  writeFileSync(path.join(profile, 'user', 'registrymodifications.xcu'), PROFILE);
  // A fixed name, so nothing in the given name reaches the program or decides where it writes.
  const input = path.join(workDir, `deck${extension}`);
  copyFileSync(file, input);
  await (run ?? runTool)(bin, ['--headless', '--norestore', '--nolockcheck', '--nodefault', `-env:UserInstallation=${pathToFileURL(profile).href}`,
    '--convert-to', to, '--outdir', made, input], {signal});
  const out = path.join(made, `deck.${to}`);
  // LibreOffice can exit cleanly without having written anything.
  if (!existsSync(out) || !statSync(out).size) throw new EngineError('TOOL_FAILED', `LibreOffice could not convert this ${extension} file`);
  return out;
};
