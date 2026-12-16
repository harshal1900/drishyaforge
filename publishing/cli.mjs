#!/usr/bin/env node
// Commands for preparing and watching publication. There is deliberately no command that approves anything.
import {createInterface} from 'node:readline';
import {draftManifest, manifestPath, saveManifest} from './src/manifest.mjs';
import {existsSync} from 'node:fs';
import {createApp} from './src/app.mjs';
import {setPassphrase, startServer} from './src/server.mjs';
import {Refused} from './src/util.mjs';

const [command, argument] = process.argv.slice(2);
const PORT = Number(process.env.DRISHYAFORGE_PUBLISH_PORT || 4310);
const HELP = `node publishing/cli.mjs <command>
  draft <episode folder>    write publish/publish.json from the episode's files
  submit <episode folder>   send the current content for review (approves nothing)
  serve                     start the private review page
  set-passphrase            choose the sign-in passphrase (you type it, in a terminal)
  status                    list episodes and their state
  dry-run <episode id>      show what would be done
  run                       process approved work once (mock)
  pause                     stop all sending (resume from the review page)
  check-audit               check that the history has not been edited`;

const askHidden = (question) => new Promise((resolve) => {
  const rl = createInterface({input: process.stdin, output: process.stdout, terminal: true});
  rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); resolve(answer); });
  rl._writeToOutput = () => {};
  process.stdout.write(question);
});

try {
  if (command === 'draft') {
    if (existsSync(manifestPath(argument))) throw new Refused('publish.json already exists; it was left alone.');
    saveManifest(argument, draftManifest(argument));
    console.log(`Wrote ${manifestPath(argument)}`);
  } else if (!['submit', 'serve', 'set-passphrase', 'status', 'dry-run', 'run', 'pause', 'check-audit'].includes(command)) {
    console.log(HELP);
    process.exitCode = command ? 1 : 0;
  } else {
    const app = createApp({baseUrl: () => `http://127.0.0.1:${PORT}`});
    if (command === 'submit') {
      const r = await app.service.submit(argument);
      console.log(r.unchanged ? `No change: ${r.id} is ${app.service.status(r.id)}` : `Submitted ${r.id}. A person must approve it on the review page.`);
    } else if (command === 'serve') {
      const {url} = await startServer({app, port: PORT});
      console.log(`Review page (mock mode, this computer only): ${url}`);
    } else if (command === 'set-passphrase') {
      if (!process.stdin.isTTY) throw new Refused('Run this yourself in a terminal. It will not read a passphrase from a script.');
      const first = await askHidden('New passphrase (12 characters or more): ');
      if (first !== await askHidden('Type it again: ')) throw new Refused('The two did not match.');
      setPassphrase(app.store, first);
      console.log('Passphrase saved.');
    } else if (command === 'status') {
      for (const e of app.service.list()) console.log(`${e.id}: ${e.status}`);
      if (app.service.paused()) console.log('Publishing is PAUSED.');
    } else if (command === 'dry-run') console.log(app.publisher.plan(argument).join('\n'));
    else if (command === 'run') { await app.publisher.runDue(); console.log('Done (mock).'); }
    else if (command === 'pause') { app.service.setPaused(true, 'command line'); console.log('Paused.'); }
    else console.log(app.store.verifyAudit() ? 'History is intact.' : 'HISTORY HAS BEEN ALTERED.');
    if (command !== 'serve') app.close();
  }
} catch (error) {
  console.error(error instanceof Refused ? error.message : error);
  process.exitCode = 1;
}
