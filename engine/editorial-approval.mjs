// Storyboard approval is a person's act. It lives beside the project, never inside the document, so no operation,
// planner or agent tool can set it; a surface for people (terminal command or signed-in page) calls
// approveStoryboard. Any change to the plan leaves the approval behind.
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {contentHash, writeJson} from './store.mjs';
import {EngineError} from './schema.mjs';

const file = (projectDir) => path.join(projectDir, 'storyboard-approvals.json');
const read = (projectDir) => (existsSync(file(projectDir)) ? JSON.parse(readFileSync(file(projectDir), 'utf8')) : []);

/**
 * What a person looks at when approving: the plan, the words, pictures, staging and timing of each scene, and who and
 * where it shows. Sound levels, mouth cues and titles may still change.
 */
export const storyboardHash = (doc) => contentHash({
  storyboard: doc.storyboard ?? [],
  scenes: doc.timeline.scenes.map(({id, duration, layers = [], narration = [], setId, camera, actions, lighting}) => ({id, duration, layers, narration,
    ...Object.fromEntries(Object.entries({setId, camera, actions, lighting}).filter(([, v]) => v !== undefined))})),
  sets: doc.sets ?? [], cast: doc.cast ?? [], characters: doc.characters ?? [],
});

/** {state: 'none' | 'draft' | 'approved' | 'stale', hash, approval?} */
export const storyboardState = (projectDir, doc) => {
  const hash = storyboardHash(doc);
  if (!doc.storyboard?.length && !doc.timeline.scenes.length) return {state: 'none', hash};
  const all = read(projectDir);
  const approval = all.findLast((a) => a.hash === hash);
  return approval ? {state: 'approved', hash, approval} : {state: all.length ? 'stale' : 'draft', hash};
};

/** `hash` is the one the person was shown, so a change made meanwhile is not approved unseen. */
export const approveStoryboard = (projectDir, doc, {by, hash, confirm} = {}) => {
  if (confirm !== true || typeof by !== 'string' || !by.trim()) throw new EngineError('BAD_REQUEST', 'a person must say who they are and confirm');
  const state = storyboardState(projectDir, doc);
  if (state.state === 'none') throw new EngineError('BAD_REQUEST', 'there is no storyboard to approve');
  if (hash !== state.hash) throw new EngineError('STALE_APPROVAL', 'the storyboard changed; look at it again before approving');
  const entry = {kind: 'storyboard', hash, by: by.trim().slice(0, 80), at: new Date().toISOString()};
  writeJson(file(projectDir), [...read(projectDir), entry]);
  return entry;
};

/**
 * A final render of a project with a storyboard needs a person's approval of it as it is now. A project whose
 * storyboard was approved once keeps needing it, so deleting the storyboard does not remove the check.
 */
export const assertStoryboardApproved = (projectDir, doc) => {
  if (!doc.storyboard?.length && !read(projectDir).length) return;
  const {state} = storyboardState(projectDir, doc);
  if (state !== 'approved') throw new EngineError('APPROVAL_REQUIRED', state === 'stale' ? 'the storyboard changed after it was approved; a person must approve it again' : 'a person must approve the storyboard before a final render');
};
