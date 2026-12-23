// The merged planning modules are reachable from the engine, the command line and the REST API, and what only a
// person may decide stays with a person. Text mocks only: no media, no network beyond loopback.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {configure, createApiServer} from '../api/server.mjs';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';

const workspace = (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-surf-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  return root;
};
const engineIn = (t, options = {}) => {
  const root = workspace(t);
  const engine = createEngine({dir: path.join(root, 'projects'), deps: {startWorker: () => {}, inspect: async () => ({kind: 'image', width: 1920, height: 1080})}, ...options});
  return {root, engine};
};
const SCRIPT = 'Our bakery opens at six every morning.\nVisit the shop on the corner today.';

test('a storyboard is proposed, applied against its revision and approved only with its hash', async (t) => {
  const {engine} = engineIn(t);
  const {id} = engine.createProject({name: 'S'});
  const plan = await engine.planStoryboard(id, {script: SCRIPT});
  assert.equal(plan.baseRevision, 1);
  engine.applyEdit(id, plan.ops, {baseRevision: plan.baseRevision});
  assert.throws(() => engine.applyEdit(id, plan.ops, {baseRevision: plan.baseRevision}), {code: 'REVISION_CONFLICT'});
  const board = await engine.getStoryboard(id);
  assert.equal(board.approval.state, 'draft');
  assert.ok(board.cues.length);
  await assert.rejects(engine.approveStoryboard(id, {by: 'Ann', hash: 'other', confirm: true}), {code: 'STALE_APPROVAL'});
  await engine.approveStoryboard(id, {by: 'Ann', hash: board.approval.hash, confirm: true});
  assert.equal((await engine.getStoryboard(id)).approval.state, 'approved');
  assert.ok((await engine.reviewRender(id)).status);
  assert.ok((await engine.planBroll(id)).requests.length);
});

test('slides and captures are planned from data', async (t) => {
  const {engine} = engineIn(t);
  const {id} = engine.createProject({name: 'S'});
  const plan = await engine.planSlides(id, {slides: [{title: 'One', points: ['a point'], notes: 'say this'}, {title: 'Two'}]});
  assert.equal(plan.mapping.length, 2);
  await assert.rejects(engine.planSlides(id, {}), {code: 'BAD_REQUEST'});
  const capture = await engine.planCapture({episode: 'demo', terminal: [{command: 'npm test'}]});
  assert.equal(capture.needs[0].kind, 'terminal-output');
  await assert.rejects(engine.planCapture({episode: 'demo', url: 'https://example.com', scenarios: [{name: 'a', steps: [{shot: 'x'}]}]}), {code: 'BAD_REQUEST'});
});

test('the command line reaches the planners and refuses approval from a pipe', async (t) => {
  const {root, engine} = engineIn(t);
  const {id} = engine.createProject({name: 'S'});
  const script = path.join(root, 'script.txt');
  writeFileSync(script, SCRIPT);
  assert.ok((await run(['storyboardPlan', id, script], engine)).ops.length);
  assert.equal((await run(['storyboard', id], engine)).approval.state, 'none');
  assert.ok((await run(['research', id], engine)).ready !== undefined);
  assert.equal((await run(['slides', id, script], engine)).format, 'outline');
  if (!process.stdin.isTTY) await assert.rejects(async () => run(['storyboardApprove', id, 'h', 'Ann'], engine), {code: 'HUMAN_REQUIRED'});
});

test('REST proposes without saving and approves a storyboard the person saw', async (t) => {
  const {engine} = engineIn(t);
  const none = async () => null;
  const server = createApiServer(await configure({DF_PORT: '0'}), {engine, modules: {brain: none, templates: none, audio: none, assets: none, renderer: () => true, probe: () => true}});
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const first = await fetch(`${origin}/api/v1/session`);
  const headers = {cookie: first.headers.get('set-cookie').split(';')[0], 'x-df-csrf': (await first.json()).csrf, origin, 'content-type': 'application/json'};
  const call = async (method, url, body) => {
    const res = await fetch(`${origin}/api/v1/${url}`, {method, headers, body: body && JSON.stringify(body)});
    return {status: res.status, json: await res.json()};
  };
  const {id} = engine.createProject({name: 'S'});
  const plan = await call('POST', `projects/${id}/storyboard`, {script: SCRIPT});
  assert.equal(plan.status, 200, JSON.stringify(plan.json));
  assert.ok(plan.json.changes.length);
  assert.equal(engine.getProject(id).revision, 1);
  await call('POST', `projects/${id}/edits`, {ops: plan.json.ops, baseRevision: plan.json.baseRevision});
  const board = await call('GET', `projects/${id}/storyboard`);
  const approved = await call('POST', `projects/${id}/storyboard/approvals`, {hash: board.json.approval.hash, by: 'Ann', confirm: true});
  assert.equal(approved.status, 200, JSON.stringify(approved.json));
  const slides = await call('POST', `projects/${id}/slides`, {file: {name: 'deck.md', data: Buffer.from('# A\n- b').toString('base64')}});
  assert.equal(slides.json.format, 'outline', JSON.stringify(slides.json));
});

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

test('assets are planned from held material and only a person confirms their rights', async (t) => {
  const {root, engine} = engineIn(t);
  const {id} = engine.createProject({name: 'A'});
  const file = path.join(root, 'bread.png');
  writeFileSync(file, PNG);
  const {asset} = await engine.importAsset(id, file, {});
  const {plan} = await engine.planAssets(id, [{id: 'n1', query: 'bread', kind: 'image'}]);
  assert.equal(plan[0].selected.id, asset.id);
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 's1', duration: 3, layers: [{id: 'l1', type: 'image', assetId: asset.id}]}}]);
  assert.equal((await engine.deliverableReport(id)).ok, false);
  const input = {use: 'commercial', accepts: ['unknown'], by: 'Ann', note: 'I took this photo'};
  await assert.rejects(engine.confirmAssetRights(id, asset.id, input), {code: 'BAD_REQUEST'});
  await engine.confirmAssetRights(id, asset.id, {...input, confirm: true});
  assert.equal((await engine.deliverableReport(id)).ok, true);
  await assert.rejects(engine.searchCatalog(), {code: 'NOT_AVAILABLE'});
  assert.deepEqual(engine.getSourceTimeMap(id, asset.id).spans, []);
  if (!process.stdin.isTTY) {
    for (const argv of [['confirmRights', id, asset.id, 'x.json'], ['clearedImport', id, file, 'x.json'], ['catalog', '--purge']]) {
      await assert.rejects(async () => run(argv, engine), {code: 'HUMAN_REQUIRED'});
    }
  }
});

test('mouth cues and word times are proposals against the revision read', async (t) => {
  const {engine} = engineIn(t);
  const {id} = engine.createProject({name: 'M'});
  engine.applyEdit(id, [
    {op: 'setCast', cast: [{id: 'pip', name: 'Pip'}]},
    {op: 'addScene', scene: {id: 's1', duration: 3, speakerId: 'pip', layers: [{id: 'c', type: 'character', character: 'pip'}], narration: [{id: 'n1', text: 'Good morning'}]}},
  ]);
  const words = [{text: 'Good', start: 0, end: 0.4}, {text: 'morning', start: 0.5, end: 1}];
  assert.equal((await engine.alignLine(id, 'n1', words)).coverage, 1);
  const plan = await engine.proposeMouthCues(id, {n1: words});
  assert.equal(plan.baseRevision, 2);
  assert.ok(plan.ops[0].changes.mouthCues.length);
  engine.applyEdit(id, plan.ops, {baseRevision: plan.baseRevision});
  await assert.rejects(engine.importRig(id, 'not json'), {code: 'BAD_REQUEST'});
  await assert.rejects(engine.proposeMouthCues(id, []), {code: 'BAD_REQUEST'});
});
