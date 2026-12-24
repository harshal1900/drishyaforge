// Reusable browser capture. Works with any web page or web app; each episode only supplies a settings file.
// Usage: npm run capture -- <episode folder>/capture.config.mjs
import {mkdirSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {importAddon} from '../engine/addons.mjs';
import {remotion, resolvePath} from '../scripts/lib/studio.mjs';
import {startServer} from './server.mjs';

const {chromium} = await importAddon('capture', 'playwright');
const file = process.argv[2];
if (!file) throw new Error('Give the settings file, e.g. episodes/my-video/capture.config.mjs');
const config = (await import(pathToFileURL(resolvePath(file)).href)).default;
const {viewport = {width: 1280, height: 800}, scale = 3, target = 'body', hide = [], context = {}, recordZoom = 2} = config;
const out = resolvePath(config.out);
for (const dir of ['screenshots', 'recordings']) {
  rmSync(path.join(out, dir), {recursive: true, force: true});
  mkdirSync(path.join(out, dir), {recursive: true});
}

const server = config.server && (await startServer(config.server.map((a) => (a.startsWith('episodes/') ? resolvePath(a) : a))));
const browser = await chromium.launch();
const manifest = {capturedAt: new Date().toISOString(), browser: `Chromium ${browser.version()} (headless)`, scale, scenarios: {}};

// Headless browsers draw no pointer, so recordings get one.
const pointer = () => addEventListener('DOMContentLoaded', () => {
  const dot = Object.assign(document.createElement('div'), {id: 'capture-pointer'});
  dot.style.cssText = 'position:fixed;left:-99px;top:-99px;width:18px;height:18px;margin:-9px;border-radius:50%;background:#fff9;border:2px solid #0008;pointer-events:none;z-index:2147483647;transition:transform .12s,opacity .25s';
  document.body.append(dot);
  addEventListener('mousemove', (e) => { dot.style.left = `${e.clientX / (Number(document.documentElement.style.zoom) || 1)}px`; dot.style.top = `${e.clientY / (Number(document.documentElement.style.zoom) || 1)}px`; }, true);
  // The pointer fades out after a click so it does not cover the button's text.
  let fade;
  addEventListener('mousemove', () => { clearTimeout(fade); dot.style.opacity = '1'; }, true);
  addEventListener('mousedown', () => (dot.style.transform = 'scale(1.8)'), true);
  addEventListener('mouseup', () => { dot.style.transform = ''; fade = setTimeout(() => (dot.style.opacity = '0'), 220); }, true);
});

const run = async (scenario, {record}) => {
  const zoom = record ? recordZoom : 1;
  const size = {width: viewport.width * zoom, height: viewport.height * zoom};
  const videoDir = path.join(out, 'recordings');
  const ctx = await browser.newContext({...context, viewport: size, deviceScaleFactor: record ? 1 : scale, ...(record ? {recordVideo: {dir: videoDir, size}} : {})});
  const started = Date.now();
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  if (record) await page.addInitScript(pointer);
  await page.goto(new URL(scenario.path ?? '', config.url).href);
  const css = [...hide.map((s) => `${s}{visibility:hidden!important}`), '*{caret-color:transparent!important}'].join('');
  await page.addStyleTag({content: css});
  if (record) await page.evaluate((z) => (document.documentElement.style.zoom = z), zoom);

  const shots = [];
  const marks = [];
  for (const step of scenario.steps) {
    const mark = (what) => marks.push({seconds: (Date.now() - started) / 1000, what});
    if (step.waitFor) await page.locator(step.waitFor).first().waitFor();
    if (step.pause && record) await page.waitForTimeout(step.pause);
    if (step.click) {
      const el = page.locator(step.click);
      if (record) {
        const box = await el.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {steps: 30});
        await page.waitForTimeout(250);
      }
      await el.click();
      mark(`click ${step.click}`);
    }
    if (step.shot) {
      mark(step.shot);
      if (record) continue;
      const area = page.locator(target).first();
      const frame = await area.boundingBox();
      // Positions of named elements, relative to the screenshot, so videos can point at them.
      const boxes = {};
      for (const [name, selector] of Object.entries(step.mark ?? {})) {
        const b = await page.locator(selector).first().boundingBox();
        boxes[name] = {x: (b.x - frame.x) / frame.width, y: (b.y - frame.y) / frame.height, w: b.width / frame.width, h: b.height / frame.height};
      }
      const name = `${scenario.name}-${step.shot}.png`;
      await area.screenshot({path: path.join(out, 'screenshots', name), animations: 'disabled'});
      shots.push({name: step.shot, file: `screenshots/${name}`, width: Math.round(frame.width * scale), height: Math.round(frame.height * scale), boxes});
    }
  }
  const log = config.log ? await page.evaluate(config.log) : [];
  const video = page.video();
  await ctx.close();
  if (problems.length) throw new Error(`Page errors in "${scenario.name}": ${problems.join(' | ')}`);
  if (!record) return {screenshots: shots, messages: log};
  const webm = path.join(videoDir, `${scenario.name}.webm`);
  renameSync(await video.path(), webm);
  const mp4 = webm.replace('.webm', '.mp4');
  remotion(['ffmpeg', '-y', '-i', webm, '-r', '30', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', mp4], {stdio: 'pipe'});
  const seconds = Number(remotion(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4], {stdio: 'pipe'}).toString().trim());
  rmSync(webm);
  return {recording: {file: `recordings/${scenario.name}.mp4`, ...size, seconds, marks}};
};

try {
  for (const scenario of config.scenarios) {
    const result = await run(scenario, {record: false});
    if (scenario.record) Object.assign(result, await run(scenario, {record: true}));
    manifest.scenarios[scenario.name] = result;
    console.log(`captured ${scenario.name}: ${result.screenshots.length} screenshots${result.recording ? `, ${result.recording.seconds.toFixed(1)} s recording` : ''}`);
  }
  writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
} finally {
  await browser.close();
  server?.stop();
}
