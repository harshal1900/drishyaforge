// The SDK is installed with the mcp add-on only, so tests in test/ reach the client through here.
import {importAddon} from '../engine/addons.mjs';

const from = (request) => importAddon('mcp', `@modelcontextprotocol/sdk/${request}`);

export const {Client} = await from('client/index.js');
export const {InMemoryTransport} = await from('inMemory.js');
export const {ProgressNotificationSchema} = await from('types.js');
export const {StdioClientTransport} = await from('client/stdio.js');
