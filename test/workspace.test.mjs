import assert from 'node:assert/strict';
import path from 'node:path';
import {test} from 'node:test';
import {outputDir, resolvePath, root, workspaceDir, ws} from '../scripts/lib/workspace.mjs';

test('the workspace is workspace/ or outside the repository, never among tracked files', () => {
  assert.equal(workspaceDir({DRISHYAFORGE_WORKSPACE: 'workspace'}), path.join(root, 'workspace'));
  assert.equal(workspaceDir({DRISHYAFORGE_WORKSPACE: '../elsewhere'}), path.resolve(root, '../elsewhere'));
  for (const bad of ['.', '..', '/', 'src', 'examples/mine', 'public']) assert.throws(() => workspaceDir({DRISHYAFORGE_WORKSPACE: bad}), /workspace/);
});

test('episodes/ and outputs/ paths mean inside the workspace', () => {
  assert.equal(resolvePath('episodes/a'), ws('episodes/a'));
  assert.equal(resolvePath('./episodes/a/out/a.mp4'), path.join(outputDir('a'), 'a.mp4'));
  assert.equal(resolvePath('outputs/a'), ws('outputs/a'));
  assert.equal(resolvePath('examples/solar-system'), path.resolve('examples/solar-system'));
});

test('a workspace on another Windows drive is outside the repository', async () => {
  const {allowedWorkspace} = await import('../scripts/lib/workspace.mjs');
  const {win32} = await import('node:path');
  assert.equal(allowedWorkspace('D:\\a\\repo\\', 'C:\\Temp\\df-1', win32), true);
  assert.equal(allowedWorkspace('D:\\a\\repo\\', 'D:\\a\\repo\\workspace', win32), true);
  assert.equal(allowedWorkspace('D:\\a\\repo\\', 'D:\\a\\repo\\src', win32), false);
  assert.equal(allowedWorkspace('D:\\a\\repo\\', 'D:\\a', win32), false);
});
