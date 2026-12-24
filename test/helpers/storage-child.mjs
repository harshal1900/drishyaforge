// Run by test/storage.test.mjs as a separate process. Usage: node storage-child.mjs <action> <tenantDir> <project> <arg>
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {createEngine} from '../../engine/index.mjs';

const [action, dir, id, arg, limit] = process.argv.slice(2);
const inspect = async (file) => ({kind: file.endsWith('.mp4') ? 'video' : 'image', width: 2, height: 2, duration: 1, hasAudio: true});

if (action === 'import') {
  const engine = createEngine({dir, limits: {tenantBytes: Number(limit)}, deps: {inspect}});
  process.send('ready');
  process.once('message', async () => {
    try { await engine.importAsset(id, arg); process.send('stored'); } catch (error) { process.send(error.code ?? error.message); }
    process.disconnect();
  });
} else if (action === 'derive') {
  // Writes some output and then never finishes, until the test kills this process.
  const ffmpeg = async (args) => { writeFileSync(args.at(-1), Buffer.alloc(5000, 7)); process.send('writing'); await new Promise((resolve) => setTimeout(resolve, 600_000)); };
  const engine = createEngine({dir, limits: {tenantBytes: Number(limit)}, deps: {inspect, ffmpeg}});
  await engine.deriveAsset(id, arg, {type: 'normalize'});
}
