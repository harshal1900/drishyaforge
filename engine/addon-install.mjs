// The add-on installer for code that runs inside the engine (df detector install, df fonts install). The work is done by
// scripts/addon.mjs, which `npm run setup -- --addon <name>` runs, so both install the same way. Only a person starts it.
import {installAddon as install} from '../scripts/addon.mjs';
import {EngineError} from './schema.mjs';

/** `run(dir)` stands in for npm in tests. */
export const installAddon = async (name, {env = process.env, run} = {}) => {
  let pending;
  try {
    const dir = install(name, {env, ...(run ? {exec: (_, {cwd}) => { pending = run(cwd); }, node: () => {}} : {})});
    await pending;
    return dir;
  } catch (error) {
    throw new EngineError('TOOL_FAILED', `the ${name} add-on could not be installed: ${error.message}`);
  }
};
