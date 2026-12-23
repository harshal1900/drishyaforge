// The deferred animated story can be loaded through ordinary edit operations. Text only; nothing is rendered.
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createEngine} from '../engine/index.mjs';
import {specOps} from '../scripts/spec-ops.mjs';

test('the story spec loads into an empty project as edits', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-spec-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const spec = JSON.parse(readFileSync(new URL('../examples/second-draft/spec.json', import.meta.url), 'utf8'));
  const engine = createEngine({dir});
  const {id} = engine.createProject({name: 'Second Draft'});
  const {doc} = engine.applyEdit(id, specOps(spec), {baseRevision: 1});
  assert.equal(doc.timeline.scenes.length, spec.timeline.scenes.length);
  assert.equal(doc.cast.length, 3);
  assert.equal(doc.characters.length, spec.characters.length);
  assert.equal(doc.brief.durationTargetSeconds, 180);
});
