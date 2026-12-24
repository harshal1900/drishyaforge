#!/usr/bin/env node
// DrishyaForge over MCP Streamable HTTP. Usage: node mcp/serve-http.mjs (needs the mcp add-on, for zod).
import {mkdirSync, realpathSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {z} from './deps.mjs';
import {createAudit} from '../api/audit.mjs';
import {createSigner} from '../api/signed.mjs';
import {requireScanning} from '../engine/assets/screen.mjs';
import {sweepAtStart} from '../engine/recovery.mjs';
import {creditConsumption} from '../engine/costs.mjs';
import {createEngine} from '../engine/index.mjs';
import {ws} from '../scripts/lib/workspace.mjs';
import {fileRoutes} from './file-routes.mjs';
import {fileTools} from './file-tools.mjs';
import {importRoots} from './files.mjs';
import {configureHttp, createMcpHttpServer} from './http.mjs';
import {loadModule} from './modules.mjs';
import {fromZodTools} from './protocol.mjs';
import {cleaner, remoteTools, tenantEngines} from './remote-tools.mjs';
import {DATA_NOTE, TOOLS} from './tools.mjs';

const INSTRUCTIONS = `DrishyaForge makes and edits videos. Call capabilities first. Change a project by reading it, proposing, then applying with the revision you read. Renders are jobs. Only a person can approve; never ask for a way around that. Nothing is published. ${DATA_NOTE}`;

/**
 * `engineFor(tenant)` may be supplied by an embedding application, for example to run renders on workers.
 * Give it `localVoiceOnly` too, unless it meters outside voice services itself.
 * `creditTenant(identity)` names the tenant to the credit ledger. A token is otherwise known by a hash of its claim,
 * which differs from the tenant id a REST sign-in gives: map both to one account here.
 */
export const createHttpApp = (config, {load = loadModule, engineFor, audit = createAudit(), credits, creditTenant = (identity) => identity.tenant, ...options} = {}) => {
  sweepAtStart();
  const tools = fromZodTools(TOOLS, z);
  if (config.mode === 'local') {
    const engine = engineFor?.('local') ?? createEngine();
    const roots = importRoots();
    return createMcpHttpServer(config, {tools, instructions: INSTRUCTIONS, contextFor: (_, {signal}) => ({engine, load, roots, signal}), audit, ...options});
  }
  mkdirSync(config.tenantsDir, {recursive: true, mode: 0o700});
  // Every tenant engine, the embedder's included, refuses uploads that no scanner cleared.
  const made = engineFor ?? tenantEngines(config.tenantsDir);
  const scanned = (engine) => (typeof engine?.then === 'function' ? engine.then(scanned) : (requireScanning(engine), engine));
  const tenantEngine = (tenant) => scanned(made(tenant));
  const signer = createSigner(config.linkSecret);
  const links = fromZodTools(fileTools({signer, origin: new URL(config.resource).origin, maxUploadBytes: config.maxUploadBytes}), z);
  // Offered only when the embedder keeps a credit ledger. The tenant is the verified token's, never an argument.
  const creditTools = credits ? fromZodTools([{
    name: 'credits_get', description: `The credits your own organisation has used. ${DATA_NOTE}`, input: z.strictObject({}),
    annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
    run: (_, {identity}) => creditConsumption(credits, creditTenant(identity)),
  }], z) : [];
  return createMcpHttpServer(config, {
    tools: remoteTools(tools, {maxActiveJobs: config.limits.activeJobs, extra: [...links, ...creditTools]}),
    files: fileRoutes({signer, engineFor: tenantEngine, audit}), audit,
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
