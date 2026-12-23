// Mouth cues from word timings, and the cinematic background rule. Numbers and text only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {projectMouthCues, sceneMouthCues} from '../engine/rig-mouth.mjs';
import {actorState} from '../engine/rig-pose.mjs';
import {cinematicProblems} from '../engine/rig-stage.mjs';
import {validateDocument} from '../engine/schema.mjs';

const words = [{text: 'ma', start: 0, end: 0.4}, {text: 'moo', start: 0.5, end: 0.9}];
const scene = {id: 's', duration: 10, layers: [{type: 'character', actorId: 'a'}, {type: 'character', actorId: 'b'}], narration: [
  {id: 'n1', text: 'ma moo', speakerId: 'a', at: 1, seconds: 1},
  {id: 'n2', text: 'ma moo', speakerId: 'narrator', at: 3, seconds: 1},
  {id: 'n3', text: 'ma moo', speakerId: 'b', at: 5, seconds: 1},
]};

test('cues follow each speaker at their line time; a narrator moves nobody', () => {
  const {cues, missing} = sceneMouthCues(scene, {n1: words, n2: words});
  assert.deepEqual(cues.map((c) => [c.speakerId, c.start, c.viseme]), [['a', 1, 'mm'], ['a', 1.2, 'aa'], ['a', 1.5, 'mm'], ['a', 1.7, 'oh']]);
  assert.ok(cues.every((c) => c.approximate));
  assert.deepEqual(missing, ['n3']);
  const lines = [{start: 1, end: 2, speakerId: 'a'}];
  const at = (actorId) => actorState({scene: {...scene, mouthCues: cues}, actorId, t: 1.3, lines}).mouth;
  assert.deepEqual(at('a'), {viseme: 'aa', approximate: true});
  assert.equal(at('b').viseme, 'rest');
});

test('overlapping speech keeps one ordered track and says so', () => {
  const both = {...scene, narration: [scene.narration[0], {...scene.narration[2], at: 1.5}]};
  const {cues, warnings} = sceneMouthCues(both, {n1: words, n3: words});
  assert.ok(cues.every((c, i) => !i || c.start >= cues[i - 1].end));
  assert.match(warnings[0], /speaks over/);
});

test('the story spec gets valid cues and is refused a flat backdrop or preview mouths', () => {
  const spec = JSON.parse(readFileSync('examples/second-draft/spec.json', 'utf8'));
  const timings = Object.fromEntries(spec.timeline.scenes.flatMap((s) => s.narration.map((n) => [n.id, words])));
  for (const {sceneId, cues} of projectMouthCues(spec, timings)) spec.timeline.scenes.find((s) => s.id === sceneId).mouthCues = cues;
  assert.ok(spec.timeline.scenes.some((s) => s.mouthCues?.length));
  assert.deepEqual(validateDocument(spec), []);
  assert.deepEqual(cinematicProblems(spec), []);
  spec.timeline.scenes[0].approximateMouth = true;
  spec.sets[0].background = [{color: '#000000'}];
  assert.match(cinematicProblems(spec).map((p) => p.message).join(';'), /no background.*previews only/);
  assert.deepEqual(cinematicProblems({...spec, brief: {style: 'creator'}}), []);
});

test('mouth cues are ordered per speaker, so two people may overlap', async () => {
  const {validateDocument} = await import('../engine/schema.mjs');
  const scene = (cues) => ({schemaVersion: 1, brief: {}, assets: [], audio: {music: [], sfx: []}, transcripts: {}, cast: [], timeline: {fps: 30, scenes: [{id: 's1', duration: 4, layers: [], mouthCues: cues}]}});
  const cue = (actorId, start, end) => ({actorId, start, end, viseme: 'aa'});
  const overlap = (cues) => validateDocument(scene(cues)).filter((p) => p.path.includes('mouthCues'));
  assert.deepEqual(overlap([cue('a', 0, 2), cue('b', 1, 3)]), []);
  assert.equal(overlap([cue('a', 1, 2), cue('a', 0, 1)]).length, 1);
});
