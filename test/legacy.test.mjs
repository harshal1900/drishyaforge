// A legacy episode folder becomes an engine project through operations. Text files only; nothing is made.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {run} from '../engine/cli.mjs';
import {checkContinuity} from '../engine/continuity.mjs';
import {createEngine} from '../engine/index.mjs';
import {validateDocument} from '../engine/schema.mjs';

const example = (name) => fileURLToPath(new URL(`../examples/${name}`, import.meta.url));
const studio = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-legacy-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return {dir, engine: createEngine({dir: path.join(dir, 'projects'), deps: {inspect: async () => ({kind: 'image', width: 800, height: 600})}})};
};

test('a dialogue episode keeps its words, speakers, voices and characters', async (t) => {
  const {engine} = studio(t);
  const before = readFileSync(path.join(example('slow-seed'), 'episode.json'), 'utf8');
  const made = await run(['episode', example('slow-seed')], engine);
  const {doc, revision} = engine.getProject(made.projectId);
  assert.equal(revision, made.revision);
  assert.deepEqual(validateDocument(doc), []);
  const source = JSON.parse(before);
  assert.deepEqual(doc.timeline.scenes.map((s) => s.id), source.scenes.map((s) => s.id));
  assert.deepEqual(doc.timeline.scenes.flatMap((s) => s.narration.map((n) => [n.speakerId, n.text])), source.scenes.flatMap((s) => s.dialogue.map((l) => [l.who, l.say])));
  assert.deepEqual(doc.cast.map((c) => [c.id, c.rig, !!c.voiceId]), [['pip', 'pip', true], ['moss', 'moss', true]]);
  assert.equal(doc.timeline.scenes[0].layers.filter((l) => l.type === 'character').length, 2);
  assert.equal(doc.brief.narration.mode, 'tts');
  assert.deepEqual(checkContinuity(doc).problems.filter((p) => p.severity === 'error'), []);
  assert.ok(made.unmapped.some((m) => /estimated/.test(m)));
  assert.equal(readFileSync(path.join(example('slow-seed'), 'episode.json'), 'utf8'), before);
});

test('a story episode brings its headings, pictures and claims, and supports no claim by itself', async (t) => {
  const {engine} = studio(t);
  const made = await engine.importEpisode(example('solar-system'));
  const {doc} = engine.getProject(made.projectId);
  assert.deepEqual(validateDocument(doc), []);
  assert.deepEqual(doc.assets.map((a) => a.name), ['orbits.svg']);
  assert.ok(doc.timeline.scenes.flatMap((s) => s.layers).some((l) => l.type === 'image' && l.assetId === doc.assets[0].id));
  assert.ok(doc.timeline.scenes[0].layers.some((l) => l.text === 'Our solar system'));
  assert.ok(doc.research.claims.length > 0 && doc.research.claims.every((c) => !c.evidence.length));
  assert.equal((await engine.checkResearch(made.projectId)).ready, false);
});

test('a picture outside the episode folder is left out and said so', async (t) => {
  const {dir, engine} = studio(t);
  const folder = path.join(dir, 'episode');
  mkdirSync(folder);
  writeFileSync(path.join(dir, 'private.png'), 'not part of the episode');
  writeFileSync(path.join(folder, 'project.json'), JSON.stringify({title: 'T', subject: 's', audience: 'all', language: 'en'}));
  writeFileSync(path.join(folder, 'episode.json'), JSON.stringify({episode: 'one', take: 'v1', scenes: [{id: 'a', template: 'closing', say: ['Goodbye for now.'], props: {title: 'Bye', picture: '../private.png'}}]}));
  const made = await engine.importEpisode(folder);
  assert.deepEqual(engine.getProject(made.projectId).doc.assets, []);
  assert.ok(made.unmapped.some((m) => /private\.png/.test(m)));
  await assert.rejects(engine.importEpisode(path.join(dir, 'nowhere')), {code: 'BAD_REQUEST'});
});
