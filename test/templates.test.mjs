// Templates only produce operations, so they are checked as data.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applyOps} from '../engine/ops.mjs';
import {emptyDocument, STYLES} from '../engine/schema.mjs';
import {buildFromTemplate, listTemplates, registerTemplate, unregisterTemplate} from '../engine/templates/index.mjs';

const assets = [
  {id: 'clip', kind: 'video', file: 'sources/clip.mp4', duration: 20, hasAudio: true},
  ...['one', 'two', 'three'].map((id) => ({id, kind: 'image', file: `sources/${id}.png`, width: 1000, height: 1000})),
  {id: 'song', kind: 'audio', file: 'sources/song.wav', duration: 30},
];
const make = (brief = {}) => ({...emptyDocument(brief), assets: structuredClone(assets)});
const script = ['Start with the payoff.', 'Then show how it works.', 'End with what to do next.'];

test('every template builds a valid document in every style', () => {
  const ids = listTemplates().map((t) => t.id);
  assert.equal(ids.length, 8);
  for (const id of ids) for (const style of STYLES) {
    const doc = make();
    const {ops, ready} = buildFromTemplate(id, {doc, script, assetIds: ['clip', 'one', 'two', 'three', 'song'], style});
    const next = applyOps(doc, ops);
    assert.ok(next.timeline.scenes.length, `${id} ${style}`);
    assert.ok(ready, `${id} ${style}`);
    assert.equal(next.audio.music.length, 1);
  }
});

test('missing visuals are reported and never faked', () => {
  for (const id of ['technical-tutorial', 'social-marketing', 'creator-talking-head', 'vertical-product-ad', 'cinematic-commercial']) {
    const doc = make();
    const {ops, missing, ready} = buildFromTemplate(id, {doc, script});
    assert.equal(ready, false, id);
    assert.ok(missing.some((m) => m.required), id);
    const layers = applyOps(doc, ops).timeline.scenes.flatMap((s) => s.layers);
    assert.ok(layers.every((l) => !['image', 'video', 'logo'].includes(l.type)), id);
  }
});

test('the commercial leaves out shots it has no picture for', () => {
  const doc = make({formats: ['landscape'], brand: {name: 'Example', cta: 'Book a table'}});
  const {ops, missing} = buildFromTemplate('cinematic-commercial', {doc, assetIds: ['one', 'two']});
  const scenes = applyOps(doc, ops).timeline.scenes;
  assert.deepEqual(scenes.map((s) => s.role), ['establishing', 'action', 'cta']);
  assert.ok(missing.some((m) => m.role === 'hero' && m.required));
});

test('a talking-head edit keeps the original voice and places words where they are said', () => {
  const doc = make({narration: {mode: 'tts'}});
  doc.transcripts.clip = {segments: [{start: 0, end: 5, text: 'hello there'}, {start: 9, end: 14, text: 'the important part'}]};
  const next = applyOps(doc, buildFromTemplate('creator-talking-head', {doc, assetIds: ['clip'], script: [{text: 'important part'}]}).ops);
  assert.equal(next.brief.narration.mode, 'original');
  const [clip, words] = next.timeline.scenes[0].layers;
  assert.equal(clip.muted, undefined);
  assert.equal(words.at, 9);
  assert.equal(next.timeline.scenes[0].narration.length, 0);
});

test('silent videos set lines as type, captioned ones as captions', () => {
  const silent = make({captions: {enabled: false}});
  const a = applyOps(silent, buildFromTemplate('educational-explainer', {doc: silent, script}).ops);
  assert.ok(a.timeline.scenes.every((s) => !s.narration.length && s.layers.some((l) => l.text)));
  const captioned = make();
  const b = applyOps(captioned, buildFromTemplate('educational-explainer', {doc: captioned, script}).ops);
  assert.ok(b.timeline.scenes.every((s) => s.narration.length === 1));
});

test('only the speaker moves their mouth, and ids never collide with existing scenes', () => {
  const doc = make();
  const first = applyOps(doc, buildFromTemplate('character-story', {doc, script: [{text: 'Hi', who: 'pip'}, {text: 'Hello', who: 'moss'}]}).ops);
  for (const scene of first.timeline.scenes) assert.equal(scene.layers.filter((l) => l.type === 'character' && l.speaks).length, 1);
  const again = applyOps(first, buildFromTemplate('character-story', {doc: first, script: ['More.']}).ops);
  assert.equal(again.timeline.scenes.length, 3);
  const replaced = applyOps(first, buildFromTemplate('character-story', {doc: first, script: ['More.'], replace: true}).ops);
  assert.equal(replaced.timeline.scenes.length, 1);
});

test('bad input is refused with a stable code', () => {
  const doc = make();
  for (const input of [{doc, assetIds: ['nope']}, {doc, script: ['x'.repeat(501)]}, {doc, style: 'loud'}]) {
    assert.throws(() => buildFromTemplate('educational-explainer', input), {code: 'BAD_REQUEST'});
  }
  assert.throws(() => buildFromTemplate('unknown', {doc}), {code: 'BAD_REQUEST'});
});

test('a story uses the project cast, by id or name', () => {
  const doc = make({narration: {mode: 'tts'}});
  // Each drawn member names its rig: nobody is given another character's drawing by default.
  doc.cast = [{id: 'asha', name: 'Asha', voiceId: 'v_asha', rig: 'moss'}, {id: 'bo', name: 'Bo'}, {id: 'cy', name: 'Cy', rig: 'pip'}];
  const {ops, warnings} = buildFromTemplate('character-story', {doc, script: [{text: 'Hi.', who: 'Cy'}, {text: 'Hello.', who: 'asha'}, {text: 'Who?', who: 'zed'}]});
  const scenes = applyOps(doc, ops).timeline.scenes;
  assert.deepEqual(scenes.map((s) => s.speakerId), ['cy', 'asha', 'asha']);
  assert.equal(scenes[1].narration[0].voice, 'v_asha');
  assert.deepEqual([...new Set(scenes.flatMap((s) => s.layers).filter((l) => l.type === 'character').map((l) => l.actorId))], ['asha', 'cy']);
  assert.ok(warnings.some((w) => w.code === 'UNKNOWN_CHARACTER'));
  assert.throws(() => applyOps({...doc, cast: doc.cast.map(({rig, ...m}) => m)}, ops), {code: 'VALIDATION_FAILED'});
});

test('custom templates are validated, overridable and listed', () => {
  const env = {DRISHYAFORGE_WORKSPACE: '/nonexistent-workspace'};
  const mine = {id: 'house-explainer', name: 'House explainer', base: 'educational-explainer', style: 'cinematic', overrides: {transition: {type: 'wipe', seconds: 0.2}}, metadata: {version: '1', tags: ['house']}};
  registerTemplate(mine);
  assert.ok(listTemplates({env}).some((t) => t.id === 'house-explainer' && t.custom && t.genre === 'explainer'));
  const doc = make();
  const next = applyOps(doc, buildFromTemplate('house-explainer', {doc, script, env}).ops);
  assert.equal(next.brief.style, 'cinematic');
  assert.equal(next.timeline.scenes[1].transitionIn.type, 'wipe');
  unregisterTemplate('house-explainer');
  for (const broken of [{...mine, id: 'social-marketing'}, {...mine, base: 'nope'}, {...mine, overrides: {push: 9}}, {...mine, run: 'x'}]) assert.throws(() => registerTemplate(broken), /template/);
});
