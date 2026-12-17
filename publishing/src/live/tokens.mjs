// Where the Google refresh token is kept: {get(), set(token), delete()}. The real one is the macOS Keychain.
// The token is passed to the system tool on standard input, never as a command-line argument.
// Limit: programs running as your user may be able to read it through the same system tool.
import {spawnSync} from 'node:child_process';
import {refuse} from '../util.mjs';

const SERVICE = 'drishyaforge-publishing';
const NOT_FOUND = 44;

const securityTool = (args, input) => spawnSync('/usr/bin/security', args, {input, encoding: 'utf8', timeout: 60_000});

export const keychainStore = ({account = 'youtube', run = securityTool, platform = process.platform} = {}) => {
  if (platform !== 'darwin') refuse('Secure token storage is only built for macOS.');
  const fail = (what, status) => refuse(`The Keychain could not ${what} the sign-in (status ${status}).`);
  const get = async () => {
    const r = run(['find-generic-password', '-s', SERVICE, '-a', account, '-w']);
    if (r.status === NOT_FOUND) return null;
    if (r.status !== 0) fail('read', r.status);
    return r.stdout.trim() || null;
  };
  return {
    get,
    set: async (value) => {
      // Only characters that cannot change the meaning of the command line it is written into.
      if (!/^[\w.~+/=-]{10,2048}$/.test(value ?? '')) refuse('Google returned a token with an unexpected shape; it was not stored.');
      run(['-i'], `add-generic-password -U -s ${SERVICE} -a ${account} -w ${value}\n`);
      if (await get() !== value) refuse('The Keychain did not keep the sign-in.');
    },
    delete: async () => {
      const r = run(['delete-generic-password', '-s', SERVICE, '-a', account]);
      if (r.status !== 0 && r.status !== NOT_FOUND) fail('delete', r.status);
    },
  };
};
