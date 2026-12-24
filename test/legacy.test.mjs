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
import {legacyScene, pictureSlots, withLegacyFiles} from '../engine/legacy-layer.mjs';
import {spokenText} from '../engine/audio/language.mjs';
import {ttsRequest} from '../engine/render/narration.mjs';
import {captionCues, toSrt} from '../engine/timing.mjs';
import {wrapCues} from '../src/timeline/layout.ts';
import {usedAssets} from '../engine/render/preflight.mjs';
import {narrationTimes} from '../src/timeline/audio.ts';
import {momentFrame} from '../src/studio/timeline.ts';
import {pictureAssets, sliceScene} from '../src/timeline/plan.ts';

const example = (name) => fileURLToPath(new URL(`../examples/${name}`, import.meta.url));
const studio = (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-legacy-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return {dir, engine: createEngine({dir: path.join(dir, 'projects'), deps: {inspect: async () => ({kind: 'image', width: 800, height: 600})}})};
};

test('a dialogue episode keeps its words, speakers, voices and characters', async (t) => {
  const {engine} = studio(t);
  const before = readFileSync(path.join(example('slow-seed'), 'episode.json'), 'utf8');
  const made = await run(['episode', example('slow-seed'), '--layers'], engine);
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
  const made = await engine.importEpisode(example('solar-system'), {look: 'layers'});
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
  const made = await engine.importEpisode(folder, {look: 'layers'});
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
  const made = await engine.importEpisode(folder, {look: 'layers'});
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
  const made = await engine.importEpisode(folder, {look: 'layers'});
  assert.deepEqual(engine.getProject(made.projectId).doc.assets, []);
  assert.ok(made.unmapped.some((m) => /private\.png" was not found/.test(m)));
});

test('by default every scene of both examples is drawn by its own legacy template', async (t) => {
  for (const name of ['slow-seed', 'solar-system']) {
    const {engine} = studio(t);
    const source = JSON.parse(readFileSync(path.join(example(name), 'episode.json'), 'utf8'));
    const made = await run(['episode', example(name)], engine);
    const {doc} = engine.getProject(made.projectId);
    assert.deepEqual(validateDocument(doc), []);
    assert.deepEqual(doc.timeline.scenes.map((s) => s.layers.map((l) => [l.type, l.legacy.template])), source.scenes.map((s) => [['legacy', s.template]]));
    assert.ok(doc.timeline.scenes.every((s) => !s.transitionIn));
    assert.equal(made.unmapped.some((m) => /scene templates|background|view|settings|rig|sprout|plain (text|layers)/.test(m)), false, made.unmapped.join('\n'));
    // What the renderer and the rights gate stage.
    const ids = new Set(doc.timeline.scenes.flatMap((s) => pictureAssets(doc, s)));
    assert.deepEqual([...ids].sort(), doc.assets.map((a) => a.id).sort());
    assert.deepEqual(usedAssets(doc).map((a) => a.id).sort(), [...ids].sort());
    const files = Object.fromEntries(doc.assets.map((a) => [a.id, a.file]));
    for (const scene of doc.timeline.scenes) {
      const {legacy} = scene.layers[0];
      const slice = sliceScene(doc, scene.id);
      assert.deepEqual(slice.doc.assets.map((a) => a.id), pictureAssets(doc, scene));
      const fps = doc.timeline.fps;
      const spoken = narrationTimes({...slice.doc, timeline: {fps, scenes: slice.doc.timeline.scenes}});
      const timed = legacyScene({...legacy, props: withLegacyFiles(legacy.template, legacy.props, files)}, spoken, fps, slice.frames, scene.id);
      assert.equal(timed.lines.length, scene.narration.length);
      for (const slot of pictureSlots(legacy.template, timed.props)) assert.ok(Object.values(files).includes(slot.file));
      // Every moment the templates read can be placed.
      for (const beat of legacy.template === 'story' ? timed.props.beats : []) assert.ok(Number.isFinite(momentFrame(timed, beat.at, fps)));
      if (timed.dialogue) assert.deepEqual(timed.dialogue.map((l) => l.say), scene.narration.map((n) => n.text));
    }
  }
});

test('looks, backgrounds, own figures and template settings are kept, and edits move the timing', async (t) => {
  const {engine, folder} = rendered(t, {
    project: {video: {style: {background: 'plain', colors: {blue: '#123456'}}, captions: {size: 69}}},
    spec: {cast: {pip: {character: 'pip', colors: {main: '#ff0000'}}}},
    scenes: [
      {id: 'a', template: 'dialogue', props: {background: 'night', title: 'Hi'}, dialogue: [{who: 'pip', say: 'Hello there friend.', sprout: 0.5}]},
      {id: 'b', template: 'finale', say: ['Then press the button now.'], props: {tell: 't', act: 'a', button: 'Go', done: 'Done', series: 's', turn: 'press', press: ['button', 0.2]}},
    ],
  });
  const made = await engine.importEpisode(folder);
  const {doc} = engine.getProject(made.projectId);
  assert.deepEqual(validateDocument(doc), []);
  assert.equal(doc.brief.captions.size, 1.5);
  const [a, b] = doc.timeline.scenes;
  const first = a.layers[0].legacy;
  assert.deepEqual([first.props.background, first.cast.pip.colors.main, first.style.colors.blue, first.style.background, first.dialogue[0].sprout], ['night', '#ff0000', '#123456', 'plain', 0.5]);
  const {turn, press} = b.layers[0].legacy.props;
  assert.ok(turn[0] === 0 && press[0] === 0 && press[1] > turn[1]);
  // Changed words drop the stored caption pieces but keep a placeable moment.
  const timed = legacyScene(b.layers[0].legacy, [{line: {text: 'Other words.'}, start: 1, end: 3}], 30, 120, 'b');
  assert.deepEqual([timed.lines[0].at, timed.lines[0].frames, timed.lines[0].cues[0].text], [30, 60, 'Other words.']);
  assert.ok(momentFrame(timed, press, 30) > momentFrame(timed, turn, 30));
  assert.equal(timed.lines[0].mouth.length, 30);
});

test('a legacy layer draws only imported pictures and safe styles, and its scene cannot be split', async (t) => {
  const {engine} = studio(t);
  const made = await engine.importEpisode(example('solar-system'));
  const {doc} = engine.getProject(made.projectId);
  const scene = doc.timeline.scenes.find((s) => pictureAssets(doc, s).length);
  const changed = (edit) => { const copy = structuredClone(doc); edit(copy.timeline.scenes.find((s) => s.id === scene.id).layers[0].legacy, copy); return validateDocument(copy).map((p) => p.message); };
  assert.ok(changed((l) => { pictureSlots(l.template, l.props)[0].file = 'https://example.com/x.png'; }).some((m) => /every picture/.test(m)));
  assert.ok(changed((l) => { l.style.colors = {blue: 'url(https://example.com/x)'}; }).some((m) => /colours/.test(m)));
  assert.ok(changed((l) => { l.template = 'constructor'; }).some((m) => /template must be/.test(m)));
  assert.ok(changed((l, copy) => { copy.brief.formats = ['square']; }).some((m) => /square shape/.test(m)));
  assert.throws(() => engine.applyEdit(made.projectId, [{op: 'splitScene', sceneId: scene.id, at: 1}]), {code: 'OP_INVALID'});
  assert.throws(() => engine.applyEdit(made.projectId, [{op: 'trimScene', sceneId: scene.id, from: 1}]), {code: 'OP_INVALID'});
});

test('a recording keeps its clip, and a scene with a missing picture falls back to plain layers, saying so', async (t) => {
  const recording = {title: 'Run', width: 1920, height: 1080, seconds: 20, startAt: 2, label: 'Real'};
  const {engine, folder} = rendered(t, {files: ['assets/run.mp4'], scenes: [
    {id: 'a', template: 'recording', say: ['Watch it run.'], props: {...recording, file: 'episodes/one/assets/run.mp4'}},
    {id: 'b', template: 'recording', say: ['This one is gone.'], props: {...recording, file: 'assets/gone.mp4'}},
  ]});
  const made = await engine.importEpisode(folder);
  const {doc} = engine.getProject(made.projectId);
  assert.deepEqual(validateDocument(doc), []);
  const [a, b] = doc.timeline.scenes;
  assert.equal(a.layers[0].legacy.props.file, `asset:${doc.assets[0].id}`);
  assert.ok(b.layers.every((l) => l.type !== 'legacy'));
  assert.ok(made.unmapped.some((m) => /scene "b".*plain layers/.test(m)));
  await assert.rejects(engine.importEpisode(folder, {look: 'other'}), {code: 'BAD_REQUEST'});
});

test('the engine\'s copies of the legacy template, expression and pose names match the TypeScript source', async () => {
  const layer = await import('../engine/legacy-layer.mjs');
  const {sceneTypes} = await import('../src/registry.ts');
  const dialogue = await import('../src/studio/dialogue.ts');
  assert.deepEqual(layer.LEGACY_TEMPLATES, Object.keys(sceneTypes));
  for (const [name, {formats}] of Object.entries(sceneTypes)) assert.deepEqual(layer.templateFormats(name), formats, name);
  assert.deepEqual(layer.EXPRESSIONS, [...dialogue.expressions]);
  assert.deepEqual(layer.POSES, [...dialogue.poses]);
});

test('the progress bar, speaker names and pronunciations carry over', async (t) => {
  const {engine, folder} = rendered(t, {
    project: {voice: {pronunciations: {SQL: 'sequel'}}, video: {captions: {speakerNames: true}, style: {colors: {blue: '#123456'}}}},
    spec: {cast: {pip: {character: 'pip', name: 'Pip', colors: {accent: '#ff0000'}}}},
    scenes: [
      {id: 'a', template: 'dialogue', props: {}, dialogue: [{who: 'pip', say: 'I love SQL, not MySQL.'}]},
      {id: 'b', template: 'closing', say: ['Goodbye for now.'], props: {headline: 'Bye'}},
    ],
  });
  const made = await run(['episode', folder], engine);
  const {doc} = engine.getProject(made.projectId);
  assert.deepEqual(validateDocument(doc), []);
  assert.equal(made.unmapped.some((m) => /progress bar|speaker names|pronunciation/.test(m)), false, made.unmapped.join('\n'));

  // The voice reads the respelling; captions keep the written words.
  assert.deepEqual(ttsRequest(doc).spec.scenes[0].dialogue.map((l) => l.say), ['I love sequel, not MySQL.']);
  assert.equal(spokenText(doc.timeline.scenes[0].narration[0], doc.brief), 'I love sequel, not MySQL.');

  const [named, plain] = captionCues(doc);
  assert.deepEqual([named.text, named.speaker, named.speakerColor, plain.speaker], ['I love SQL, not MySQL.', 'Pip', '#ff0000', undefined]);
  assert.match(toSrt([named, plain]), /\nPip: I love SQL, not MySQL\.\n[^]*\nGoodbye for now\.\n/);
  assert.ok(wrapCues([{start: 0, end: 4, speaker: 'Pip', text: 'word '.repeat(30).trim()}], 30).every((c) => c.speaker === 'Pip'));
  const second = doc.timeline.scenes[1];
  const slice = sliceScene(doc, second.id);
  assert.equal(sliceScene(doc, doc.timeline.scenes[0].id).cues[0].speaker, 'Pip');
  assert.deepEqual(doc.brief.progressBar, {from: '#123456', to: '#4de1ff'});
  assert.deepEqual(slice.doc.brief.progressBar, doc.brief.progressBar);
  const fps = doc.timeline.fps, first = Math.round(doc.timeline.scenes[0].duration * fps);
  assert.deepEqual(slice.progress, {from: first, total: first + Math.round(second.duration * fps)});

  // All three can be turned off with ordinary operations, and then scenes do not depend on the video's length.
  engine.applyEdit(made.projectId, [{op: 'updateBrief', changes: {progressBar: null}}, {op: 'setCaptionStyle', changes: {speakerNames: null}}]);
  const off = engine.getProject(made.projectId).doc;
  assert.equal(captionCues(off)[0].speaker, undefined);
  assert.equal('progress' in sliceScene(off, second.id), false);
  for (const changes of [{progressBar: {from: 'url(https://example.com/x)'}}, {narration: {...off.brief.narration, pronunciations: {SQL: 3}}}]) {
    assert.throws(() => engine.applyEdit(made.projectId, [{op: 'updateBrief', changes}]));
  }
});
