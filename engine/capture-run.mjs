// Runs a browser capture: screenshots and optional recordings of listed steps on a web page, with Playwright from the
// "capture" add-on. Two callers: the person's own settings file (capture/capture.mjs; `trusted`, which may start a demo
// server and read page messages) and the engine (engine.runCapture), which runs only the validated plan of
// intake-capture.mjs: no server command, no script, a fresh profile, no downloads, and no network but the page's own.
import {mkdirSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {isIP} from 'node:net';
import path from 'node:path';
import {addonVersion, importAddon} from './addons.mjs';
import {isPublicAddress} from './assets/net.mjs';
import {EngineError} from './schema.mjs';

const INSTALL = 'install the capture add-on with "npm run setup -- --capture" (docs/MEDIA_INTAKE.md)';
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const STEP_MS = 30_000, TOTAL_MS = 600_000;

/** Playwright from the capture add-on (engine/addons.mjs). */
export const loadChromium = async (env = process.env) => {
  if (!addonVersion('capture', 'playwright', env)) throw new EngineError('UNAVAILABLE', INSTALL);
  const loaded = await importAddon('capture', 'playwright', env);
  return loaded.chromium ?? loaded.default.chromium;
};

/** Whether the page may ask for `address`, given the page it was opened on. */
export const allowedRequest = (address, start) => {
  let url;
  try { url = new URL(address); } catch { return false; }
  if (['data:', 'blob:', 'about:'].includes(url.protocol)) return true;
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) return false;
  // A page on this computer stays on it; a page elsewhere must not reach into it, under any of its names.
  if (LOOPBACK.has(new URL(start).hostname)) return LOOPBACK.has(url.hostname);
  // Nor, by number, into a private or link-local network (a cloud's metadata service), unless that is the page itself.
  return !isHere(url.hostname) && (url.hostname === new URL(start).hostname || !isPrivateNumber(url.hostname));
};

const isPrivateNumber = (host) => {
  const address = host.replace(/^\[|\]$/g, '');
  return isIP(address) !== 0 && !isPublicAddress(address);
};

const isHere = (host) => LOOPBACK.has(host) || /(^|\.)localhost\.?$|^127\.|^0\.0\.0\.0$|^\[::\]$|^\[::ffff:(127\.|7f)/.test(host);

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

/**
 * Writes screenshots/, recordings/ and manifest.json into `outDir` and returns the manifest. `ffmpeg(args)` and
 * `ffprobe(file)` turn a recording into MP4 (default: the bundled ones). `trusted` leaves the network and page messages
 * to the person's own settings; otherwise a page that leaves its own network fails the capture.
 */
export const runCapture = async (config, {outDir, chromium, trusted = false, env = process.env, ffmpeg, ffprobe, signal, log = () => {}} = {}) => {
  const {viewport = {width: 1280, height: 800}, scale = 3, target = 'body', hide = [], context = {}, recordZoom = 2} = config;
  const launcher = chromium ?? await loadChromium(env);
  for (const dir of ['screenshots', 'recordings']) {
    rmSync(path.join(outDir, dir), {recursive: true, force: true});
    mkdirSync(path.join(outDir, dir), {recursive: true});
  }
  const local = LOOPBACK.has(new URL(config.url).hostname);
  let browser;
  try {
    browser = await launcher.launch(!trusted && local ? {args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']} : {});
  } catch (error) {
    throw new EngineError('UNAVAILABLE', `the capture browser could not start: ${String(error.message).split('\n')[0]}; ${INSTALL}`);
  }
  const blocked = new Set(), strayed = new Set();
  const abort = () => browser.close().catch(() => {});
  const timer = setTimeout(abort, TOTAL_MS);
  signal?.addEventListener('abort', abort, {once: true});
  const manifest = {capturedAt: new Date().toISOString(), browser: `Chromium ${browser.version()} (headless)`, scale, scenarios: {}};

  const run = async (scenario, {record}) => {
    const zoom = record ? recordZoom : 1;
    const size = {width: viewport.width * zoom, height: viewport.height * zoom};
    const videoDir = path.join(outDir, 'recordings');
    const ctx = await browser.newContext({...(trusted ? context : {acceptDownloads: false, serviceWorkers: 'block'}), viewport: size, deviceScaleFactor: record ? 1 : scale, ...(record ? {recordVideo: {dir: videoDir, size}} : {})});
    const started = Date.now();
    if (!trusted) {
      await ctx.route('**/*', (route) => {
        const address = route.request().url();
        if (allowedRequest(address, config.url)) return route.continue();
        blocked.add(new URL(address).host);
        return route.abort();
      });
      await ctx.routeWebSocket('**/*', (socket) => (allowedRequest(socket.url(), config.url) ? socket.connectToServer() : socket.close()));
      // A redirect is followed without asking the route above, so it is watched for.
      ctx.on('request', (request) => { if (request.redirectedFrom() && !allowedRequest(request.url(), config.url)) strayed.add(new URL(request.url()).host); });
      ctx.setDefaultTimeout(STEP_MS);
    }
    const page = await ctx.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push(e.message));
    if (record) await page.addInitScript(pointer);
    await page.goto(new URL(scenario.path ?? '', config.url).href);
    const stays = () => {
      if (!trusted && (strayed.size || !allowedRequest(page.url(), config.url))) throw new EngineError('CAPTURE_FAILED', `the page was sent to another network (${[...strayed].join(', ') || new URL(page.url()).host})`);
    };
    stays();
    const css = [...hide.map((s) => `${s}{visibility:hidden!important}`), '*{caret-color:transparent!important}'].join('');
    await page.addStyleTag({content: css});
    if (record) await page.evaluate((z) => (document.documentElement.style.zoom = z), zoom);

    const shots = [], marks = [];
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
      stays();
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
        await area.screenshot({path: path.join(outDir, 'screenshots', name), animations: 'disabled'});
        shots.push({name: step.shot, file: `screenshots/${name}`, width: Math.round(frame.width * scale), height: Math.round(frame.height * scale), boxes});
      }
    }
    const messages = trusted && config.log ? await page.evaluate(config.log) : [];
    const video = page.video();
    await ctx.close();
    if (problems.length) throw new EngineError('CAPTURE_FAILED', `Page errors in "${scenario.name}": ${problems.join(' | ').slice(0, 800)}`);
    if (!record) return {screenshots: shots, messages};
    const webm = path.join(videoDir, `${scenario.name}.webm`);
    renameSync(await video.path(), webm);
    const mp4 = webm.replace(/\.webm$/, '.mp4');
    const heavy = ffmpeg && ffprobe ? {} : await import('./render/heavy.mjs');
    await (ffmpeg ?? heavy.ffmpeg)(['-v', 'error', '-y', '-i', webm, '-r', '30', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', mp4], {signal});
    const seconds = Number((await (ffprobe ?? heavy.ffprobe)(mp4, {signal})).format.duration);
    rmSync(webm);
    return {recording: {file: `recordings/${scenario.name}.mp4`, ...size, seconds, marks}};
  };

  try {
    for (const scenario of config.scenarios) {
      const result = await run(scenario, {record: false});
      if (scenario.record) Object.assign(result, await run(scenario, {record: true}));
      manifest.scenarios[scenario.name] = result;
      log(`captured ${scenario.name}: ${result.screenshots.length} screenshots${result.recording ? `, ${result.recording.seconds.toFixed(1)} s recording` : ''}`);
    }
    if (blocked.size) manifest.blocked = [...blocked];
    writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    return manifest;
  } catch (error) {
    if (signal?.aborted) throw new EngineError('CANCELLED', 'cancelled');
    throw error instanceof EngineError ? error : new EngineError('CAPTURE_FAILED', String(error.message).split('\n')[0].slice(0, 500));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    await browser.close().catch(() => {});
  }
};
