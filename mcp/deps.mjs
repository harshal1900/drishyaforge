// The MCP add-on's packages, wherever it is installed (engine/addons.mjs). Everything in mcp/ takes them from here.
import {importAddon} from '../engine/addons.mjs';

const from = (request) => importAddon('mcp', request);

export const {Server} = await from('@modelcontextprotocol/sdk/server/index.js');
export const {StdioServerTransport} = await from('@modelcontextprotocol/sdk/server/stdio.js');
export const {CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError} = await from('@modelcontextprotocol/sdk/types.js');
export const {z} = await from('zod');
