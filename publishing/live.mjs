#!/usr/bin/env node
// First private YouTube upload. Read LIVE.md first. Everything except dry-run needs the live switches.
import {ask} from './src/prompt.mjs';
import {Refused, redact} from './src/util.mjs';

const [command, argument] = process.argv.slice(2);
const PORT = Number(process.env.DRISHYAFORGE_PUBLISH_PORT || 4320);
const HELP = `node publishing/live.mjs <command>
  dry-run <episode folder>   show what a first upload would send (sends nothing, needs no setup)
  set-passphrase             passphrase for the live review page
  submit <episode folder>    send content to the live review page
  serve                      start the live review page (it cannot upload)
  connect                    sign in to Google and store the sign-in in the Keychain
  upload <episode id>        upload an approved episode as a PRIVATE video
  disconnect [--forget]      revoke the sign-in and remove it`;

const person = () => { if (!process.stdin.isTTY) throw new Refused('Run this yourself in a terminal.'); };

try {
  if (command === 'dry-run') {
    const {dryRun} = await import('./src/live/dryrun.mjs');
    console.log((await dryRun(argument)).join('\n'));
  } else if (command === 'disconnect') {
    // Allowed even with the live switches off: it only takes access away.
    person();
    const [{disconnect}, {keychainStore}, {networkTransport, oauthOnly}] = await Promise.all([import('./src/live/connect.mjs'), import('./src/live/tokens.mjs'), import('./src/live/transport.mjs')]);
    console.log(await disconnect({send: networkTransport({gate: () => {}, allow: oauthOnly}), tokens: keychainStore(), forget: argument === '--forget'}));
  } else if (['set-passphrase', 'submit', 'serve', 'connect', 'upload'].includes(command)) {
    const {createLiveApp, liveHome, uploadPrivate} = await import('./src/live/private.mjs');
    const {liveGate} = await import('./src/live/gate.mjs');
    const gate = liveGate({home: liveHome(), service: 'youtube'});
    gate();
    if (command === 'connect') {
      person();
      const [{loadClient, signIn}, {keychainStore}, {networkTransport, oauthOnly}, {PRIVATE_SCOPE}] = await Promise.all([import('./src/live/connect.mjs'), import('./src/live/tokens.mjs'), import('./src/live/transport.mjs'), import('./src/live/policy.mjs')]);
      const stop = new AbortController();
      process.once('SIGINT', () => stop.abort());
      await signIn({client: loadClient(liveHome()), tokens: keychainStore(), send: networkTransport({gate, allow: oauthOnly}), scope: PRIVATE_SCOPE, signal: stop.signal,
        show: (url) => console.log(`Open this address in your browser on this computer (Ctrl-C cancels):\n${url}`)});
      console.log('Connected. The sign-in is in the Keychain.');
    } else if (command === 'upload') {
      person();
      const {keychainStore} = await import('./src/live/tokens.mjs');
      const result = await uploadPrivate({id: argument, tokens: keychainStore(),
        confirm: async ({title, version}) => (await ask(`Upload "${title}" (version ${version.slice(0, 12)}) as a PRIVATE video? Type "upload private": `)) === 'upload private'});
      console.log(`${result.state}${result.videoId ? `, video id ${result.videoId}` : ''}${result.error ? `: ${result.error}` : ''}`);
      if (result.state !== 'published') process.exitCode = 1;
    } else {
      const app = createLiveApp({baseUrl: () => `http://127.0.0.1:${PORT}`});
      if (command === 'serve') {
        const {startServer} = await import('./src/server.mjs');
        const {url} = await startServer({app, port: PORT, tick: 0});
        console.log(`LIVE review page (private-first mode, this computer only): ${url}`);
      } else {
        if (command === 'submit') {
          const r = await app.service.submit(argument);
          console.log(`Submitted ${r.id} to the live review page. A person must approve it.`);
        } else {
          person();
          const {setPassphrase} = await import('./src/server.mjs');
          const first = await ask('New passphrase (12 characters or more): ', {hidden: true});
          if (first !== await ask('Type it again: ', {hidden: true})) throw new Refused('The two did not match.');
          setPassphrase(app.store, first);
          console.log('Passphrase saved.');
        }
        app.close();
      }
    }
  } else {
    console.log(HELP);
    process.exitCode = command ? 1 : 0;
  }
} catch (error) {
  console.error(redact(error instanceof Refused ? error.message : error.stack ?? error));
  process.exitCode = 1;
}
