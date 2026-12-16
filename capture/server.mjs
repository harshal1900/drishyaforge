// Starts a demo server and waits until it says it is ready. Shared by tests and captures.
import {spawn} from 'node:child_process';

export const startServer = async (command, ready = /https?:\/\//, cwd = process.cwd()) => {
  const [bin, ...args] = command;
  const child = spawn(bin, args, {cwd, stdio: ['ignore', 'pipe', 'pipe']});
  let output = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server not ready in 30 s: ${output}`)), 30000);
    const read = (d) => { output += d; if (ready.test(output)) { clearTimeout(timer); resolve(); } };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Server stopped (${code}): ${output}`)); });
  });
  return {stop: () => child.kill(), output: () => output};
};
