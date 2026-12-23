// What a final render needs from a person: the storyboard approval when there is a storyboard. No media is made.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';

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
