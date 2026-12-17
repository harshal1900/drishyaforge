import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {after} from 'node:test';
import {createMockPlatform} from '../src/adapters/mock.mjs';
import {createManualAdapter} from '../src/adapters/manual.mjs';
import {createApp} from '../src/app.mjs';
import {draftManifest, saveManifest} from '../src/manifest.mjs';

export const HOUR = 3600_000;
export const PASS = 'test-passphrase-local-only';
const temps = [];
export const apps = [];
after(() => { apps.forEach((a) => { try { a.close(); } catch {} }); temps.forEach((d) => rmSync(d, {recursive: true, force: true})); });

export const episodeFolder = (root, {youtube = {}, linkedin = {}, ready = true} = {}) => {
  const folder = path.join(root, 'demo-episode');
  mkdirSync(path.join(folder, 'out', 'thumbnails'), {recursive: true});
  mkdirSync(path.join(folder, 'publish'), {recursive: true});
  for (const f of ['demo-episode-landscape.mp4', 'demo-episode-portrait.mp4', 'demo-episode-landscape.srt', 'demo-episode-portrait.srt']) writeFileSync(path.join(folder, 'out', f), `content of ${f}`);
  writeFileSync(path.join(folder, 'out', 'thumbnails', 'thumbnail-a-1920x1080.png'), 'png');
  writeFileSync(path.join(folder, 'publish', 'youtube.md'), '## Title\nA title\n## Description\nWords\n## Tags\na, b\n## Pinned comment\nHello');
  writeFileSync(path.join(folder, 'publish', 'linkedin.md'), '## Post\nA post\n## First comment\nSources');
  const m = draftManifest(folder);
  if (ready) m.disclosures = {madeForKids: false, syntheticMedia: false, paidPromotion: false};
  Object.assign(m.platforms.youtube, youtube);
  Object.assign(m.platforms.linkedin, linkedin);
  saveManifest(folder, m);
  return folder;
};

export const setup = async (options = {}) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-test-'));
  temps.push(root);
  const clock = {time: Date.parse('2027-01-01T00:00:00Z')};
  const home = path.join(root, 'data');
  const platform = createMockPlatform(mkdirSync(home, {recursive: true}) && home, 'youtube', options.faults ?? []);
  const adapters = {youtube: platform, linkedin: createManualAdapter('linkedin')};
  const app = createApp({home, now: () => clock.time, adapters});
  apps.push(app);
  const folder = episodeFolder(root, options);
  const {id, version} = await app.service.submit(folder);
  const job = (p = 'youtube') => app.service.jobs(id).find((j) => j.platform === p);
  const approve = (platforms = ['youtube']) => app.service.approve(id, app.service.episode(id).version, 'owner', platforms);
  const later = async (ms) => { clock.time += ms; await app.publisher.runDue(); };
  return {root, home, app, adapters, folder, id, version, clock, job, approve, later, videos: () => Object.values(platform.inspect().videos), calls: () => platform.inspect().calls.map((c) => c.step)};
};
