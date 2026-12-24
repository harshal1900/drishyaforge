// Reusable browser capture. Works with any web page or web app; each episode only supplies a settings file.
// Usage: npm run capture -- <episode folder>/capture.config.mjs
// The settings file is your own code and is trusted: it may start a demo server. The work is in engine/capture-run.mjs.
import {pathToFileURL} from 'node:url';
import {runCapture} from '../engine/capture-run.mjs';
import {resolvePath} from '../scripts/lib/studio.mjs';
import {startServer} from './server.mjs';

const file = process.argv[2];
if (!file) throw new Error('Give the settings file, e.g. episodes/my-video/capture.config.mjs');
const config = (await import(pathToFileURL(resolvePath(file)).href)).default;
const server = config.server && (await startServer(config.server.map((a) => (a.startsWith('episodes/') ? resolvePath(a) : a))));
try {
  await runCapture(config, {outDir: resolvePath(config.out), trusted: true, log: console.log});
} finally {
  server?.stop();
}
