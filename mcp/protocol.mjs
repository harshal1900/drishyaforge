// The stateless part of MCP over plain JSON-RPC, used by the Streamable HTTP transport. It has no dependencies of its
// own: tools arrive already defined (mcp/tools.mjs), so stdio and HTTP serve the same definitions.
import {EngineError} from '../engine/schema.mjs';
import {redact} from '../scripts/lib/jobs.mjs';

export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const MAX_ARGUMENT_BYTES = 1024 * 1024;

/** Adapts zod-based tool definitions. `z` is passed in so that this file does not import it. */
export const fromZodTools = (tools, z) => tools.map(({input, ...tool}) => ({
  ...tool,
  inputSchema: z.toJSONSchema(input, {io: 'input'}),
  parse: (args) => input.safeParse(args),
}));

export const rpcError = (id, code, message) => ({jsonrpc: '2.0', id, error: {code, message}});
const result = (id, value) => ({jsonrpc: '2.0', id, result: value});
const reply = (value, isError = false) => ({content: [{type: 'text', text: JSON.stringify(value)}], ...(isError ? {isError} : {})});

export const isRequest = (m) => typeof m?.method === 'string' && (typeof m.id === 'string' || Number.isInteger(m.id));

/**
 * The response to one request, or null for a notification or a client's response. `clean` rewrites what leaves the
 * server (results and error texts).
 */
export const handleMessage = async (message, {tools, context, instructions, serverInfo, clean = (v) => v}) => {
  if (!isRequest(message)) return null;
  const {id, method, params = {}} = message;
  if (method === 'initialize') {
    const wanted = params.protocolVersion;
    return result(id, {
      protocolVersion: PROTOCOL_VERSIONS.includes(wanted) ? wanted : PROTOCOL_VERSIONS[0],
      capabilities: {tools: {}}, serverInfo, instructions,
    });
  }
  if (method === 'ping') return result(id, {});
  if (method === 'tools/list') return result(id, {tools: tools.map(({name, description, annotations, inputSchema}) => ({name, description, annotations, inputSchema}))});
  if (method !== 'tools/call') return rpcError(id, -32601, 'method not found');
  const tool = tools.find((t) => t.name === params.name);
  if (!tool) return rpcError(id, -32602, `unknown tool "${String(params.name).slice(0, 80)}"`);
  try {
    const args = params.arguments ?? {};
    if (Buffer.byteLength(JSON.stringify(args)) > MAX_ARGUMENT_BYTES) throw new EngineError('BAD_REQUEST', 'the arguments are too large');
    const parsed = tool.parse(args);
    if (!parsed.success) throw new EngineError('BAD_REQUEST', 'invalid arguments', parsed.error.issues.map((i) => ({path: i.path.join('.'), message: i.message})));
    return result(id, reply(clean(await tool.run(parsed.data, context))));
  } catch (error) {
    if (error instanceof EngineError) return result(id, reply(clean({error: {code: error.code, message: error.message, details: error.details}}), true));
    console.error(redact(String(error?.stack ?? error)));
    return result(id, reply({error: {code: 'INTERNAL', message: 'the operation failed; see the server log'}}, true));
  }
};
