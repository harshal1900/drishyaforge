// The capture runner and its engine entry point with a stand-in browser: no browser, server or FFmpeg runs.
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {allowedRequest, loadChromium, runCapture} from '../engine/capture-run.mjs';
import {createEngine} from '../engine/index.mjs';

const temp = (t) => { const dir = mkdtempSync(path.join(os.tmpdir(), 'df-cap-test-')); t.after(() => rmSync(dir, {recursive: true, force: true})); return dir; };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

/** Playwright's shape, as far as the runner uses it. `requests` are asked of the route when a page opens. */
const browser = ({requests = [], redirect} = {}) => {
  const seen = {launch: [], contexts: [], clicks: [], routed: [], sockets: [], closed: 0};
  const box = {x: 100, y: 50, width: 200, height: 100};
  const chromium = {launch: async (options) => {
    seen.launch.push(options);
    return {version: () => '0', close: async () => { seen.closed++; }, newContext: async (settings) => {
      seen.contexts.push(settings);
      let handler, onRequest, address;
      const locator = (selector) => ({first: () => locator(selector), waitFor: async () => {}, click: async () => seen.clicks.push(selector),
        boundingBox: async () => (selector === 'body' ? {x: 0, y: 0, width: 1280, height: 800} : box), screenshot: async ({path: to}) => writeFileSync(to, Buffer.concat([PNG, Buffer.from(to)]))});
      return {
        route: async (_, h) => { handler = h; }, routeWebSocket: async (_, h) => { h({url: () => 'wss://elsewhere.example/', close: () => seen.sockets.push('closed'), connectToServer: () => seen.sockets.push('open')}); },
        on: (_, h) => { onRequest = h; }, setDefaultTimeout() {}, close: async () => {},
        newPage: async () => ({on() {}, video: () => null, addStyleTag: async () => {}, locator, url: () => address, goto: async (to) => {
          address = to;
          for (const url of requests) await handler?.({request: () => ({url: () => url}), continue: () => seen.routed.push(['ok', url]), abort: () => seen.routed.push(['no', url])});
          if (redirect) onRequest?.({redirectedFrom: () => ({}), url: () => redirect});
        }}),
      };
    }};
  }};
  return {chromium, seen};
};

const scenarios = [{name: 'main', steps: [{waitFor: '#app', shot: 'start', mark: {button: '#go'}, says: 'Press go.'}, {click: '#go'}, {shot: 'after'}]}];

test('a page on this computer stays on it, and a page elsewhere cannot reach into it', () => {
  const local = 'http://localhost:4173/', remote = 'https://example.com/';
  for (const address of ['http://127.0.0.1:8000/api', 'ws://localhost:4173/ws', 'data:image/png;base64,AA==']) assert.ok(allowedRequest(address, local), address);
  for (const address of ['https://example.com/x.js', 'file:///etc/passwd', 'ftp://localhost/', 'nonsense']) assert.ok(!allowedRequest(address, local), address);
  for (const host of ['localhost', 'localhost.', 'a.localhost', '127.1', '0.0.0.0', '[::1]', '[::ffff:127.0.0.1]']) assert.ok(!allowedRequest(`http://${host}:22/`, remote), host);
  assert.ok(allowedRequest('https://cdn.example.net/a.js', remote));
  for (const host of ['10.0.0.8', '192.168.1.1', '169.254.169.254', '[fd00::1]']) assert.ok(!allowedRequest(`http://${host}/`, remote), host);
  assert.ok(allowedRequest('http://10.0.0.8/a.js', 'http://10.0.0.8/'), 'a page the person allowed by its private address');
});

test('outside requests are stopped and listed, and a redirect away fails the capture', async (t) => {
  const made = browser({requests: ['http://localhost:4173/app.js', 'https://tracker.example/x']});
  const config = {url: 'http://localhost:4173/', scenarios};
  const manifest = await runCapture(config, {outDir: temp(t), chromium: made.chromium});
  assert.deepEqual(manifest.blocked, ['tracker.example']);
  assert.deepEqual(made.seen.routed.map((r) => r[0]), ['ok', 'no']);
  assert.deepEqual(made.seen.sockets, ['closed']);
  assert.equal(made.seen.contexts[0].acceptDownloads, false);
  assert.equal(made.seen.contexts[0].serviceWorkers, 'block');
  assert.match(made.seen.launch[0].args[0], /host-resolver-rules/);
  const away = browser({redirect: 'https://elsewhere.example/'});
  await assert.rejects(runCapture(config, {outDir: temp(t), chromium: away.chromium}), {code: 'CAPTURE_FAILED', message: /another network/});
  assert.equal(away.seen.closed, 1);
});

test('the engine captures, imports the pictures and proposes scenes; agents need the person\'s switch', async (t) => {
  const root = temp(t), made = browser();
  const env = {DRISHYAFORGE_ADDONS: path.join(root, 'none')};
  const engine = createEngine({dir: path.join(root, 'projects'), deps: {env, chromium: made.chromium, inspect: async () => ({kind: 'image', width: 1280, height: 800})}});
  const {id} = engine.createProject({name: 'Tutorial'});
  const input = {url: 'http://localhost:4173/', scenarios};
  await assert.rejects(engine.runCapture(id, input, {agent: true}), {code: 'NOT_ENTITLED'});
  await assert.rejects(engine.runCapture(id, {url: 'https://example.com/', scenarios}), {code: 'BAD_REQUEST'});
  await assert.rejects(engine.runCapture(id, {...input, scenarios: [{name: 'x', steps: [{type: '#password'}]}]}), {code: 'BAD_REQUEST'});
  env.DRISHYAFORGE_CAPTURE = 'on';
  await assert.rejects(engine.runCapture(id, {url: 'https://example.com/', scenarios}, {agent: true, allowRemote: true}), {code: 'BAD_REQUEST'});
  const result = await engine.runCapture(id, input, {agent: true});
  assert.deepEqual(Object.keys(result.assets), ['screenshots/main-start.png', 'screenshots/main-after.png']);
  assert.equal(result.ops.length, 2);
  assert.deepEqual(result.missing, []);
  assert.equal(result.ops[0].scene.narration[0].text, 'Press go.');
  engine.applyEdit(id, result.ops, {baseRevision: result.baseRevision});
  assert.deepEqual(made.seen.clicks, ['#go']);
  const hosted = createEngine({dir: path.join(root, 'projects'), localVoiceOnly: true, deps: {env, chromium: made.chromium}});
  await assert.rejects(hosted.runCapture(id, input), {code: 'NOT_ENTITLED'});
});

test('without the add-on the runner says how to install it, and the pinned version is the one declared', async (t) => {
  const env = {DRISHYAFORGE_ADDONS: temp(t)};
  // A checkout with the older capture/node_modules still works; otherwise the refusal names the command.
  if (!existsSync(new URL('../capture/node_modules/playwright', import.meta.url))) await assert.rejects(loadChromium(env), {code: 'UNAVAILABLE', message: /--capture/});
  assert.match(readFileSync(new URL('../addons/capture/package.json', import.meta.url), 'utf8'), /"playwright": "1\.66\.0"/);
});
