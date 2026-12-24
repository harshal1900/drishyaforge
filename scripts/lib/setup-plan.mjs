// What `npm run setup` would do for a set of flags. Pure, so it can be shown and tested without installing.
export const SETUP_FLAGS = {
  '--light': 'engine dependencies only: no voice, no headless browser, nothing to render with yet',
  '--no-voice': 'captions-only videos: skip the local voice add-on',
  '--mcp': 'also the MCP server dependencies',
  '--capture': 'also the optional browser capture (downloads a Chromium)',
  '--addon <name>': 'install only that optional add-on (kept in your workspace, so upgrades keep it)',
  '--dry-run': 'print the commands and run nothing',
  '--help': 'show this list',
};

/**
 * Remotion keeps its browser beside the package.json of the folder it is run from. An installed engine renders from the
 * consuming project, so the browser is fetched there, where upgrading the engine does not delete it.
 */
export const commandFolder = (command, {installed, root, project}) => (installed && command.endsWith(' browser ensure') ? project : root);

/**
 * `installed`: the engine is a dependency of another project, which has installed its own packages already.
 * `addons`: the add-ons there is a manifest for. `--addon <name>` installs just that one; `--<name>` adds it to a setup.
 */
export const planSetup = (flags = [], {installed = false, remotionCli, addons = ['capture', 'mcp', 'tts']} = {}) => {
  const only = [], also = new Set(), set = new Set();
  for (let i = 0; i < flags.length; i++) {
    const [flag, joined] = flags[i].split(/=(.*)/s);
    if (flag === '--addon') {
      const name = joined ?? flags[++i];
      if (!addons.includes(name)) throw new Error(`there is no add-on "${name ?? ''}"; there are: ${addons.join(', ')}`);
      only.push(name);
    } else if (joined === undefined && Object.hasOwn(SETUP_FLAGS, flag)) set.add(flag);
    else if (joined === undefined && addons.includes(flag.slice(2)) && flag.startsWith('--')) also.add(flag.slice(2));
    else throw new Error(`unknown option ${flags[i]}; see npm run setup -- --help`);
  }
  const wants = (f) => set.has(f);
  for (const name of ['mcp', 'capture']) if (wants(`--${name}`)) also.add(name);
  if (wants('--light') && also.has('capture')) throw new Error('--light and --capture ask for opposite things');
  const light = wants('--light');
  // Only add-ons were named: nothing else is touched.
  const justAddons = only.length > 0 && !also.size && [...set].every((f) => f === '--dry-run');
  const voice = !justAddons && !light && !wants('--no-voice');
  const names = [...new Set([...(voice ? ['tts'] : []), ...['mcp', 'capture'].filter((n) => also.has(n)), ...also, ...only])];
  return [
    ...(installed || justAddons ? [] : ['npm ci']),
    ...names.map((name) => `node scripts/addon.mjs install ${name}`),
    ...(light || justAddons ? [] : [installed ? `node "${remotionCli}" browser ensure` : 'npx remotion browser ensure']),
  ];
};
