// A legacy episode folder becomes an engine project through operations. Text files only; nothing is made.
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync} from 'node:fs';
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
  const figures = doc.timeline.scenes[0].layers.filter((l) => l.type === 'character');
  assert.deepEqual([...new Set(figures.map((l) => l.actorId))], ['pip', 'moss']);
  assert.deepEqual(figures.filter((l) => l.actorId === 'pip').map((l) => [l.expression, l.pose]), [['worried', 'point'], ['worried', 'rest'], ['happy', 'cheer'], ['happy', 'rest']]);
  assert.deepEqual([doc.timeline.scenes[0].narration[0].at, doc.timeline.scenes[0].narration[0].pauseAfter], [0.6, 0.4]);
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

// Stand-ins: the files hold text, and the test's inspector says what each would be.
const rendered = (t, {scenes, project = {}, spec = {}, cached = {}, files = []}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-legacy-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const put = (file, text) => { mkdirSync(path.dirname(path.join(dir, file)), {recursive: true}); writeFileSync(path.join(dir, file), text); };
  put('episode/project.json', JSON.stringify({title: 'T', subject: 's', audience: 'all', language: 'en', ...project}));
  put('episode/episode.json', JSON.stringify({episode: 'one', take: 'v1', ...spec, scenes}));
  for (const file of files) put(`episode/${file}`, file);
  for (const [file, text] of Object.entries(cached)) put(`cache/${file}`, text);
  const inspect = async (file) => (/\.wav$/.test(file) ? {kind: 'audio', duration: 4} : /\.mp4$/.test(file) ? {kind: 'video', duration: 20, width: 1920, height: 1080} : {kind: 'image', width: 800, height: 600});
  const engine = createEngine({dir: path.join(dir, 'projects'), deps: {inspect, publicDir: path.join(dir, 'cache')}});
  return {engine, folder: path.join(dir, 'episode')};
};
const importedDoc = async (t, given) => {
  const {engine, folder} = rendered(t, given);
  const made = await engine.importEpisode(folder);
  const {doc} = engine.getProject(made.projectId);
  assert.deepEqual(validateDocument(doc), []);
  return {doc, made};
};
const sounds = Object.fromEntries(['music', 'whoosh', 'send', 'pop', 'chime'].map((n) => [`shared/audio/${n}.wav`, n]));

test('recorded takes, music, effects and environment sounds carry over with the legacy timing', async (t) => {
  const {doc, made} = await importedDoc(t, {
    cached: {...sounds, 'episodes/one/v1/narration.json': JSON.stringify({voice: 'kokoro', scenes: {a: [{say: 'Rain starts to fall.', file: 'a-1.wav', seconds: 2}], b: [{say: 'Other words.', file: 'b-1.wav', seconds: 2}]}}),
      'episodes/one/v1/a-1.wav': 'take', 'episodes/one/v1/b-1.wav': 'old take'},
    files: ['assets/rain.wav'],
    scenes: [
      {id: 'a', template: 'story', say: ['Rain starts to fall.'], props: {environmentSounds: [{file: 'assets/rain.wav', at: [0, 0], volume: 0.5, changes: [{at: [0, 0.5], volume: 0.2}]}], beats: [{at: [0, 0], heading: 'Rain', view: 'headline', big: 'Rain'}]}},
      {id: 'b', template: 'closing', say: ['Goodbye for now.'], props: {headline: 'Bye', takeaway: 'Stay dry.'}},
    ],
  });
  const [a, b] = doc.timeline.scenes;
  const asset = (id) => doc.assets.find((x) => x.id === id);
  assert.equal(asset(a.narration[0].assetId).name, 'a-1.wav');
  assert.equal(asset(a.narration[0].assetId).rights.voiceType, 'synthetic');
  assert.equal(a.narration[0].seconds, 2);
  assert.equal(b.narration[0].assetId, undefined);
  assert.deepEqual(b.layers.map((l) => l.text), ['Bye', 'Stay dry.']);
  const tracks = doc.audio.tracks;
  const music = tracks.find((x) => x.kind === 'music');
  assert.ok(music.loop && music.duckDb < 0 && asset(music.assetId).rights.status === 'owned');
  const rain = tracks.filter((x) => x.kind === 'ambience');
  assert.equal(rain.length, 2);
  assert.ok(rain[0].gainDb > rain[1].gainDb && rain.every((x) => x.duckDb === 0) && rain[1].in === rain[0].duration);
  assert.equal(asset(rain[0].assetId).rights.status, 'unverified');
  assert.equal(tracks.filter((x) => x.kind === 'sfx').length, 1);
  assert.ok(made.unmapped.some((m) => /scene "b" does not match/.test(m)));
  assert.ok(made.unmapped.some((m) => /rain\.wav" has no recorded rights/.test(m)));
});

test('each story view becomes layers, and what it cannot show is named', async (t) => {
  const beat = (view, more) => ({at: [0, 0], heading: view, view, ...more});
  const views = [
    beat('tree', {rows: [{depth: 0, label: 'Root'}, {depth: 1, label: 'Leaf', detail: 'small'}], note: {at: 'Second', text: 'Note'}}),
    beat('compare', {sides: [{label: 'Old', points: ['slow']}, {label: 'New', points: ['fast']}]}),
    beat('map', {nodes: [{id: 'x', label: 'App'}, {id: 'y', label: 'Server'}], messages: [{at: [0, 0.5], from: 'x', to: 'y', label: 'hi'}]}),
    beat('transform', {frame: 'f', input: 'in', fn: 'f()', output: 'out', outside: {label: 'Remote', detail: 'unused'}, cues: {fn: [0, 0], output: [0, 0.5], outside: [0, 0.8]}}),
    beat('media', {layers: [{file: 'assets/clip.mp4', kind: 'video', width: 1920, height: 1080, startAt: 3, box: {x: 0, y: 0, w: 1, h: 0.5}}], camera: []}),
  ];
  const {doc, made} = await importedDoc(t, {
    files: ['assets/clip.mp4'],
    scenes: views.map((v) => ({id: v.view, template: 'story', say: ['First words. Second words.'], props: {beats: [v]}})),
  });
  const layers = Object.fromEntries(doc.timeline.scenes.map((s) => [s.id, s.layers]));
  assert.equal(layers.tree[1].text, 'Root\n   Leaf (small)');
  assert.ok(layers.tree[2].type === 'callout' && layers.tree[2].at > 0);
  assert.deepEqual(layers.compare.filter((l) => l.type === 'callout').map((l) => l.text), ['Old\n• slow', 'New\n• fast']);
  assert.deepEqual(layers.map.find((l) => l.type === 'diagram').items, ['App', 'Server']);
  assert.ok(layers.map.some((l) => l.text === 'App → Server: hi'));
  assert.deepEqual(layers.transform.find((l) => l.type === 'diagram').items, ['in', 'f()', 'out']);
  assert.deepEqual([layers.media[1].type, layers.media[1].in, layers.media[1].box.h], ['video', 3, 0.5]);
  assert.ok(made.unmapped.some((m) => /transform view settings frame/.test(m)));
  assert.ok(made.unmapped.some((m) => /media view settings camera/.test(m)));
  // Nothing was generated yet, so no track is made, and that is said.
  assert.deepEqual(doc.audio.tracks, []);
  assert.ok(made.unmapped.some((m) => /node scripts\/sound\.mjs/.test(m)));
});

test('a linked folder inside an episode cannot bring in a file from outside it', async (t) => {
  const {engine, folder} = rendered(t, {scenes: [{id: 'a', template: 'closing', say: ['Bye.'], props: {headline: 'Bye', picture: 'assets/out/private.png'}}]});
  mkdirSync(path.join(folder, '..', 'elsewhere'));
  writeFileSync(path.join(folder, '..', 'elsewhere', 'private.png'), 'private');
  mkdirSync(path.join(folder, 'assets'));
  // A junction needs no special right on Windows; elsewhere the type is ignored.
  symlinkSync(path.resolve(folder, '..', 'elsewhere'), path.join(folder, 'assets', 'out'), 'junction');
  const made = await engine.importEpisode(folder);
  assert.deepEqual(engine.getProject(made.projectId).doc.assets, []);
  assert.ok(made.unmapped.some((m) => /private\.png" was not found/.test(m)));
});
