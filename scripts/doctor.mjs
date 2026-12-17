// Says whether this computer is ready to make videos.
import {existsSync, statfsSync} from 'node:fs';
import os from 'node:os';
import {at, remotionResult, root, ws} from './lib/studio.mjs';

let failed = 0;
const report = (name, ok, detail, optional = false) => {
  if (!ok && !optional) failed++;
  console.log(ok ? 'OK  ' : optional ? '--  ' : 'MISS', name.padEnd(22), detail);
};
const [major, minor] = process.versions.node.split('.').map(Number);
report('Node.js 22.18+', major > 22 || (major === 22 && minor >= 18), process.version);
report('video engine', existsSync(at('node_modules/remotion')), existsSync(at('node_modules/remotion')) ? 'installed' : 'run: npm run setup');
if (existsSync(at('node_modules/@remotion/cli'))) report('FFmpeg (bundled)', remotionResult(['ffmpeg', '-version']).status === 0, 'comes with Remotion');
report('local voice', existsSync(at('tts/node_modules/kokoro-js')), existsSync(at('tts/node_modules/kokoro-js')) ? 'installed' : 'run: npm run setup', true);
report('voice model', existsSync(at('tts/models')), existsSync(at('tts/models')) ? 'downloaded' : 'about 330 MB, downloads on the first video', true);
report('browser capture', existsSync(at('capture/node_modules/playwright')), 'optional: npm run setup -- --capture', true);
report('workspace', true, ws());
for (const old of ['episodes', 'history', 'preferences', 'public']) if (existsSync(at(old))) report(`old ${old}/ folder`, false, 'no longer read: move its contents into the workspace', true);
const free = statfsSync(root);
const gb = (free.bavail * free.bsize) / 1e9;
report('free disk space', gb > 3, `${gb.toFixed(1)} GB`);
report('memory', os.totalmem() > 7e9, `${Math.round(os.totalmem() / 2 ** 30)} GB (8 GB or more recommended)`, true);
console.log(failed ? `\n${failed} item(s) need attention.` : '\nReady.');
process.exit(failed ? 1 : 0);
