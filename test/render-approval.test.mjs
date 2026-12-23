// What a final render needs from a person: the storyboard approval, and a preview approval bound to the outputs. No media is made.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';
import {updateJob} from '../engine/jobs.mjs';

const project = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-approval-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const engine = createEngine({dir, deps: {startWorker: () => {}}});
  const {id} = engine.createProject({name: 'a'});
  const edit = (...ops) => engine.applyEdit(id, ops).revision;
  const preview = () => engine.approve(id, {revision: engine.getProject(id).revision, kind: 'preview', by: 'Asha'});
  const final = (options = {}) => engine.requestRender(id, {quality: 'final', ...options});
  edit({op: 'addScene', scene: {id: 's1', duration: 2, layers: [], narration: []}});
  return {engine, id, edit, preview, final};
};
const board = [{sceneId: 's1', text: 'The opening.'}];
const approveBoard = async ({engine, id}) => engine.approveStoryboard(id, {hash: (await engine.getStoryboard(id)).approval.hash, by: 'Asha', confirm: true});

test('a final render of a storyboarded project waits for a person to approve the storyboard', async (t) => {
  const p = project(t);
  p.edit({op: 'setStoryboard', storyboard: board});
  p.preview();
  assert.throws(p.final, {code: 'APPROVAL_REQUIRED', message: /storyboard/});
  assert.equal(p.engine.requestRender(p.id, {}).state, 'queued'); // previews never wait
  await approveBoard(p);
  assert.equal(p.final().state, 'queued');

  p.edit({op: 'updateScene', sceneId: 's1', changes: {duration: 3}});
  p.preview();
  assert.throws(p.final, {code: 'APPROVAL_REQUIRED', message: /changed after it was approved/});
  await approveBoard(p);
  p.edit({op: 'setStoryboard', storyboard: []}); // removing it does not remove the check
  p.preview();
  assert.throws(p.final, {code: 'APPROVAL_REQUIRED', message: /storyboard/});
});

test('a piped shell, which is how an agent would call it, cannot approve a storyboard', async (t) => {
  const p = project(t);
  p.edit({op: 'setStoryboard', storyboard: board});
  const {approval} = await p.engine.getStoryboard(p.id);
  if (!process.stdin.isTTY) await assert.rejects(async () => run(['storyboardApprove', p.id, approval.hash, 'Agent'], p.engine), {code: 'HUMAN_REQUIRED'});
  assert.equal((await p.engine.getStoryboard(p.id)).approval.state, 'draft');
});

test('an approval covers the shapes that were previewed, at the settings of that revision', (t) => {
  const p = project(t);
  const finished = (formats) => {
    const job = p.engine.requestRender(p.id, {formats});
    updateJob(p.engine.projectDir(p.id), job.id, {state: 'done'});
  };
  p.edit({op: 'updateBrief', changes: {formats: ['landscape', 'vertical']}});
  finished(['landscape']);
  const entry = p.preview();
  assert.deepEqual(entry.outputs.map((o) => [o.quality, o.formats, o.output.width, o.output.height, o.output.fps]), [['final', ['landscape'], 1920, 1080, 30]]);
  assert.equal(p.final({formats: ['landscape']}).state, 'queued');
  assert.throws(() => p.final({formats: ['vertical']}), {code: 'APPROVAL_REQUIRED', message: /does not cover vertical/});
  assert.throws(() => p.final({formats: ['landscape', 'vertical']}), {code: 'APPROVAL_REQUIRED'});
  finished(['vertical']);
  p.preview();
  assert.equal(p.final({formats: ['landscape', 'vertical']}).state, 'queued');

  // Another size is another revision, and the earlier approval stays behind.
  p.edit({op: 'setExport', resolution: '720p'});
  assert.throws(() => p.final({formats: ['landscape']}), {code: 'APPROVAL_REQUIRED'});
});

test('an approval recorded without output settings, or made for other ones, covers no final render', (t) => {
  const p = project(t);
  p.preview();
  const file = path.join(p.engine.projectDir(p.id), 'approvals.json');
  const [entry] = JSON.parse(readFileSync(file, 'utf8'));
  const {outputs, ...old} = entry;
  writeFileSync(file, JSON.stringify([old]));
  assert.throws(p.final, {code: 'APPROVAL_REQUIRED', message: /approve its preview again/});
  writeFileSync(file, JSON.stringify([{...entry, outputs: [{...outputs[0], output: {...outputs[0].output, fps: 60}}]}]));
  assert.throws(p.final, {code: 'APPROVAL_REQUIRED', message: /does not cover/});
  writeFileSync(file, JSON.stringify([entry]));
  assert.equal(p.final().state, 'queued');
});
