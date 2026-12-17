// End-to-end demonstration with a throwaway data folder. Every platform is simulated.
// Usage: node publishing/demo.mjs [episode folder] [--serve]
import {cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createApp} from './src/app.mjs';
import {setPassphrase, startServer} from './src/server.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const serve = args.includes('--serve');
const source = path.resolve(args.find((a) => !a.startsWith('--')) ?? path.join(here, '..', 'examples', 'solar-system'));
const work = mkdtempSync(path.join(tmpdir(), 'df-demo-'));
const folder = path.join(work, 'episode', path.basename(source));
cpSync(source, folder, {recursive: true});
rmSync(path.join(folder, 'publish', 'publish.json'), {force: true});

// Without a rendered video there is nothing to preview, so small stand-ins are used and said so.
if (!existsSync(path.join(folder, 'out', `${path.basename(source)}-landscape.mp4`))) {
  mkdirSync(path.join(folder, 'out'), {recursive: true});
  for (const format of ['landscape', 'portrait']) writeFileSync(path.join(folder, 'out', `${path.basename(source)}-${format}.mp4`), `placeholder ${format} video`);
  console.log('No rendered videos found: using placeholder files. Render the episode first to preview real ones.');
}

export const DEMO_PASSPHRASE = 'demo-passphrase-local-only';
const app = createApp({home: path.join(work, 'data'), baseUrl: () => 'http://127.0.0.1:4311'});
setPassphrase(app.store, DEMO_PASSPHRASE);
const server = await startServer({app, port: serve ? 4311 : 0, tick: serve ? 2000 : 0});
const {id, version} = await app.service.submit(folder, 'demo agent');
console.log(`Submitted "${id}" (version ${version.slice(0, 12)}). Demo data: ${work}`);

if (serve) {
  console.log(`Open ${server.url} and sign in with: ${DEMO_PASSPHRASE}`);
} else {
  // Drives the real web pages the way a browser would.
  let cookie = '';
  const post = async (pathname, fields) => {
    const res = await fetch(server.url + pathname, {method: 'POST', redirect: 'manual', headers: {origin: server.url, cookie, 'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(fields)});
    if (res.status !== 303) throw new Error(`${pathname} returned ${res.status}`);
    return res;
  };
  cookie = (await post('/login', {passphrase: DEMO_PASSPHRASE, next: '/'})).headers.get('set-cookie').split(';')[0];
  const csrf = /name="csrf" value="([^"]+)"/.exec(await (await fetch(server.url, {headers: {cookie}})).text())[1];
  await app.service.edit(id, version, 'demo owner', (m) => { m.disclosures = {madeForKids: false, syntheticMedia: false, paidPromotion: false}; m.platforms.youtube.visibility = 'public'; });
  const current = app.service.episode(id).version;
  console.log(app.publisher.plan(id).join('\n'));
  await post(`/e/${id}/approve`, [['csrf', csrf], ['version', current], ['platform', 'youtube'], ['platform', 'linkedin']]);
  console.log('Approved on the review page (simulated owner).');
  await app.publisher.runDue();
  for (const job of app.service.jobs(id)) console.log(`${job.platform}: ${job.state} (${job.steps.map((s) => `${s.name}=${s.status}`).join(', ')})`);
  for (const step of ['post_video', 'add_thumbnail', 'add_captions', 'add_first_comment']) {
    const job = app.service.jobs(id).find((j) => j.platform === 'linkedin');
    if (job.steps.some((s) => s.name === step)) await post(`/e/${id}/tick`, {csrf, platform: 'linkedin', step});
  }
  const pin = app.service.jobs(id).find((j) => j.platform === 'youtube').steps.some((s) => s.name === 'pin_comment');
  if (pin) await post(`/e/${id}/tick`, {csrf, platform: 'youtube', step: 'pin_comment'});
  console.log(`Result (SIMULATED, nothing left this computer): ${app.service.status(id)}. History intact: ${app.store.verifyAudit()}`);
  await server.close();
  app.close();
  rmSync(work, {recursive: true, force: true});
}
