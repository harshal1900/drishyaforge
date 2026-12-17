// Installs what the studio needs inside this folder, from the lockfiles. Nothing is installed system-wide.
//   npm run setup               video engine and the free local voice
//   npm run setup -- --capture  also the optional browser capture (downloads a Chromium)
//   npm run setup -- --no-voice captions-only videos
import {execSync} from 'node:child_process';
import {node, root} from './lib/studio.mjs';
import {createWorkspace} from './lib/workspace.mjs';

const flags = process.argv.slice(2);
console.log('your work will be kept in', createWorkspace());
// Skips an unused GPU download on Linux, and with it the archive library that has open advisories.
const env = {...process.env, ONNXRUNTIME_NODE_INSTALL_CUDA: 'skip'};
const sh = (command) => { console.log(`> ${command}`); execSync(command, {cwd: root, stdio: 'inherit', env}); };
sh('npm ci');
if (!flags.includes('--no-voice')) sh('npm ci --prefix tts');
if (flags.includes('--capture')) { sh('npm ci --prefix capture'); sh('npm exec --prefix capture -- playwright install chromium'); }
sh('npx remotion browser ensure');
node(['scripts/doctor.mjs']);
