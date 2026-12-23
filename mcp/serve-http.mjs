#!/usr/bin/env node
// DrishyaForge over MCP Streamable HTTP. Usage: node mcp/serve-http.mjs (needs npm ci --prefix mcp, for zod).
import {mkdirSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {z} from 'zod';
import {createEngine} from '../engine/index.mjs';
import {ws} from '../scripts/lib/workspace.mjs';
import {importRoots} from './files.mjs';
import {configureHttp, createMcpHttpServer} from './http.mjs';
import {loadModule} from './modules.mjs';
import {fromZodTools} from './protocol.mjs';
import {cleaner, remoteTools} from './remote-tools.mjs';
import {DATA_NOTE, TOOLS} from './tools.mjs';

const INSTRUCTIONS = `DrishyaForge makes and edits videos. Call capabilities first. Change a project by reading it, proposing, then applying with the revision you read. Renders are jobs. Only a person can approve; never ask for a way around that. Nothing is published. ${DATA_NOTE}`;

/** `engineFor(tenant)` may be supplied by an embedding application, for example to run renders on workers. */
export const createHttpApp = (config, {load = loadModule, engineFor, ...options} = {}) => {
  const tools = fromZodTools(TOOLS, z);
  if (config.mode === 'local') {
    const engine = engineFor?.('local') ?? createEngine();
    const roots = importRoots();
    return createMcpHttpServer(config, {tools, instructions: INSTRUCTIONS, contextFor: (_, {signal}) => ({engine, load, roots, signal}), ...options});
  }
  mkdirSync(config.tenantsDir, {recursive: true, mode: 0o700});
  const engines = new Map();
  const tenantEngine = engineFor ?? ((tenant) => {
    if (!engines.has(tenant)) engines.set(tenant, createEngine({dir: path.join(config.tenantsDir, tenant, 'projects')}));
    return engines.get(tenant);
  });
  return createMcpHttpServer(config, {
    tools: remoteTools(tools, {maxActiveJobs: config.limits.activeJobs}),
    instructions: INSTRUCTIONS,
    clean: cleaner([config.tenantsDir, ws()]),
    contextFor: (identity, {signal}) => ({engine: tenantEngine(identity.tenant), load, roots: [], signal}),
    ...options,
  });
};

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try {
    const config = configureHttp();
    const server = createHttpApp(config);
    server.once('error', (error) => { console.error(error.message); process.exitCode = 1; })
      .listen(config.port, config.host, () => console.error(`DrishyaForge MCP (${config.mode}) on http://${config.host.includes(':') ? `[${config.host}]` : config.host}:${server.address().port}${config.path ?? '/mcp'}`));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
