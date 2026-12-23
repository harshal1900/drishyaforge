// Starts an engine entry point from an npm bin. Entry points run only when they are the script Node was given,
// and a bin is reached through a link or a shim, so the real file is put in its place first.
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const boot = async (relative) => {
  const url = new URL(relative, import.meta.url);
  const file = fileURLToPath(url);
  // Inside node_modules the default workspace would be deleted by the next install, so use the current folder.
  if (file.split(path.sep).includes('node_modules')) process.env.DRISHYAFORGE_WORKSPACE ||= path.resolve('drishyaforge-workspace');
  process.argv[1] = file;
  try {
    return await import(url.href);
  } catch (error) {
    if (error?.code !== 'ERR_MODULE_NOT_FOUND' || !/@modelcontextprotocol|'zod'/.test(error.message)) throw error;
    console.error(`The MCP dependencies are not installed. Run: npm ci --ignore-scripts --prefix "${fileURLToPath(new URL('../mcp', import.meta.url))}"`);
    process.exitCode = 1;
    return null;
  }
};
