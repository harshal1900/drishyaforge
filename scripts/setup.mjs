// Installs what the studio needs inside this folder, from the lockfiles. Nothing is installed system-wide.
//   npm run setup               video engine and the free local voice
//   npm run setup -- --help     the lighter and optional variants
import {execSync} from 'node:child_process';
import {createRequire} from 'node:module';
import path from 'node:path';
import {addonNames} from '../engine/addons.mjs';
import {commandFolder, planSetup, SETUP_FLAGS} from './lib/setup-plan.mjs';
import {node, root} from './lib/studio.mjs';
import {createWorkspace, installed} from './lib/workspace.mjs';

const flags = process.argv.slice(2);
let commands;
const remotionCli = installed ? path.join(path.dirname(createRequire(import.meta.url).resolve('@remotion/cli/package.json')), 'remotion-cli.js') : undefined;
try { commands = planSetup(flags, {installed, remotionCli, addons: addonNames()}); } catch (error) { console.error(error.message); process.exit(2); }
if (flags.includes('--help')) {
  for (const [flag, what] of Object.entries(SETUP_FLAGS)) console.log(flag.padEnd(16), what);
  console.log(`add-ons: ${addonNames().join(', ')}`);
} else if (flags.includes('--dry-run')) {
  for (const command of commands) console.log(command);
} else {
  console.log('your work will be kept in', createWorkspace());
  // Skips an unused GPU download on Linux, and with it the archive library that has open advisories.
  const env = {...process.env, ONNXRUNTIME_NODE_INSTALL_CUDA: 'skip'};
  for (const command of commands) { console.log(`> ${command}`); execSync(command, {cwd: commandFolder(command, {installed, root, project: process.env.DRISHYAFORGE_PROJECT_DIR}), stdio: 'inherit', env}); }
  // The doctor reports what a lighter setup left out, and would fail it for that.
  if (!flags.includes('--light') && commands.some((c) => !c.startsWith('node scripts/addon.mjs'))) node(['scripts/doctor.mjs']);
}
