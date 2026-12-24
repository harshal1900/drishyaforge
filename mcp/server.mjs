#!/usr/bin/env node
// DrishyaForge over MCP, on stdio only: no port is opened. Usage: node mcp/server.mjs
import {mkdirSync, realpathSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError} from '@modelcontextprotocol/sdk/types.js';
import {z} from 'zod';
import {sweepAtStart} from '../engine/recovery.mjs';
import {createEngine, EngineError} from '../engine/index.mjs';
import {redact} from '../scripts/lib/jobs.mjs';
import {importRoots} from './files.mjs';
import {loadModule} from './modules.mjs';
import {DATA_NOTE, TOOLS} from './tools.mjs';

const MAX_ARGUMENT_BYTES = 1024 * 1024;
const INSTRUCTIONS = `DrishyaForge makes and edits videos locally. Call capabilities first. Change a project by reading it, proposing, then applying with the revision you read. Renders are jobs. Only a person can approve; never ask for a way around that. Nothing is published. ${DATA_NOTE}`;

const reply = (value, isError = false) => ({content: [{type: 'text', text: JSON.stringify(value)}], ...(isError ? {isError} : {})});

/** Engine errors carry stable codes. Anything else stays in the server log, so local details are not sent out. */
const failure = (error) => {
  if (error instanceof EngineError) return reply({error: {code: error.code, message: error.message, details: error.details}}, true);
  console.error(redact(String(error?.stack ?? error)));
  return reply({error: {code: 'INTERNAL', message: 'the operation failed; see the server log'}}, true);
};

export const createServer = ({engine = createEngine(), load = loadModule, roots = importRoots(), pollMs} = {}) => {
  const server = new Server({name: 'drishyaforge', version: '0.1.0-alpha'}, {capabilities: {tools: {}}, instructions: INSTRUCTIONS});
  const tools = new Map(TOOLS.map((t) => [t.name, t]));

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS.map(({name, description, input, annotations}) => ({name, description, annotations, inputSchema: z.toJSONSchema(input, {io: 'input'})})),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const {name, arguments: args = {}} = request.params;
    const tool = tools.get(name);
    if (!tool) throw new McpError(ErrorCode.InvalidParams, `unknown tool "${String(name).slice(0, 80)}"`);
    try {
      if (Buffer.byteLength(JSON.stringify(args)) > MAX_ARGUMENT_BYTES) throw new EngineError('BAD_REQUEST', 'the arguments are too large');
      const parsed = tool.input.safeParse(args);
      if (!parsed.success) throw new EngineError('BAD_REQUEST', 'invalid arguments', parsed.error.issues.map((i) => ({path: i.path.join('.'), message: i.message})));
      const progressId = extra._meta?.progressToken;
      const progress = progressId === undefined ? undefined
        : (step, message) => extra.sendNotification({method: 'notifications/progress', params: {progressToken: progressId, progress: step, message}});
      return reply(await tool.run(parsed.data, {engine, load, roots, pollMs, signal: extra.signal, progress}));
    } catch (error) {
      return failure(error);
    }
  });
  return server;
};

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  console.log = console.info = console.debug = console.error; // stdout carries the protocol only
  sweepAtStart();
  const roots = importRoots();
  if (!process.env.DRISHYAFORGE_IMPORT_ROOTS) mkdirSync(roots[0], {recursive: true});
  await createServer({roots}).connect(new StdioServerTransport());
}
