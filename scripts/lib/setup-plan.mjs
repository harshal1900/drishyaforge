// What `npm run setup` would do for a set of flags. Pure, so it can be shown and tested without installing.
export const SETUP_FLAGS = {
  '--light': 'engine dependencies only: no voice, no headless browser, nothing to render with yet',
  '--no-voice': 'captions-only videos: skip the local voice add-on',
  '--mcp': 'also the MCP server dependencies',
  '--capture': 'also the optional browser capture (downloads a Chromium)',
  '--pdf': 'also the optional PDF page renderer (pdf.js and a canvas library, about 70 MB)',
  '--dry-run': 'print the commands and run nothing',
  '--help': 'show this list',
};

/**
 * Remotion keeps its browser beside the package.json of the folder it is run from. An installed engine renders from the
 * consuming project, so the browser is fetched there, where upgrading the engine does not delete it.
 */
export const commandFolder = (command, {installed, root, project}) => (installed && command.endsWith(' browser ensure') ? project : root);

/** `installed`: the engine is a dependency of another project, which has installed its own packages already. */
export const planSetup = (flags = [], {installed = false, remotionCli} = {}) => {
  const unknown = flags.find((f) => !Object.hasOwn(SETUP_FLAGS, f));
  if (unknown) throw new Error(`unknown option ${unknown}; see npm run setup -- --help`);
  const wants = (f) => flags.includes(f);
  if (wants('--light') && wants('--capture')) throw new Error('--light and --capture ask for opposite things');
  const light = wants('--light');
  return [
    ...(installed ? [] : ['npm ci']),
    ...(light || wants('--no-voice') ? [] : ['npm ci --prefix tts']),
    ...(wants('--mcp') ? ['npm ci --ignore-scripts --prefix mcp'] : []),
    ...(wants('--capture') ? ['npm ci --prefix capture', 'npm exec --prefix capture -- playwright install chromium'] : []),
    // Installed into the workspace from a committed lockfile; scripts/addon.mjs does the copying.
    ...(wants('--pdf') ? ['node scripts/addon.mjs pdf'] : []),
    ...(light ? [] : [installed ? `node "${remotionCli}" browser ensure` : 'npx remotion browser ensure']),
  ];
};
