// Per-line narration reuse with a stand-in voice that writes placeholder bytes. No speech is made.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {addNarration} from '../engine/render/narration.mjs';

test('only changed lines are recorded again, even after moving scenes', async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'df-lines-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const asked = [];
  const synthesize = async ({spec}) => {
    const scenes = {};
    for (const scene of spec.scenes) {
      scenes[scene.id] = scene.dialogue.map((d, i) => {
        asked.push(d.say);
        writeFileSync(path.join(root, `${scene.id}-${i}.wav`), 'placeholder');
        return {file: `${scene.id}-${i}.wav`, seconds: 1};
      });
    }
    return {dir: root, narration: {scenes}};
  };
  const doc = (scenes, language = 'en') => ({brief: {language, narration: {mode: 'tts'}}, assets: [],
    timeline: {scenes: Object.entries(scenes).map(([id, texts]) => ({id, duration: 5, narration: texts.map((text) => ({id: `${id}-${text}`, text}))}))}});
  const run = async (document) => {
    asked.length = 0;
    const out = await addNarration({doc: document, workDir: root, stageDir: path.join(root, 'stage'), files: {}, synthesize, localOnly: true});
    assert.ok(out.doc.timeline.scenes.every((s) => s.narration.every((l) => l.assetId && l.seconds === 1)));
    return [...asked];
  };
  assert.deepEqual(await run(doc({a: ['one', 'two']})), ['one', 'two']);
  assert.deepEqual(await run(doc({a: ['one', 'changed']})), ['changed']);
  assert.deepEqual(await run(doc({b: ['two'], a: ['one']})), []);
  assert.deepEqual(await run(doc({a: ['one']}, 'hi')), ['one']);
});
