#!/usr/bin/env node
// Portable stdio launcher for the existing DrishyaForge MCP server.
// It does not implement an engine or an MCP server; it execs DRISHYAFORGE_HOME/mcp/server.mjs.
import {existsSync, realpathSync, statSync} from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';

const home = process.env.DRISHYAFORGE_HOME;
if (!home) {
  console.error('DrishyaForge: set DRISHYAFORGE_HOME to your engine checkout (see docs/PLUGIN_INSTALLATION.md).');
  process.exit(2);
}
const server = path.resolve(home, 'mcp', 'server.mjs');
if (!existsSync(server) || !statSync(server).isFile()) {
  console.error(`DrishyaForge: MCP server not found at ${server}. Check DRISHYAFORGE_HOME and run "npm ci --ignore-scripts --prefix mcp" in the checkout.`);
  process.exit(2);
}
const child = spawn(process.execPath, [realpathSync(server)], {stdio: 'inherit', env: process.env});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', (error) => { console.error(`DrishyaForge: could not start MCP server: ${error.message}`); process.exitCode = 1; });
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});
