import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {similar} from '../scripts/history.mjs';
import {formatsFor} from '../scripts/lib/studio.mjs';
import {sections, validate} from '../scripts/validate.mjs';
import {buildTimeline, momentFrame} from '../src/studio/timeline.ts';

test('duplicate topics are found, unrelated ones are not', () => {
  const past = [{number: 1, topic: 'The water cycle', title: 'How rain happens', keywords: []}];
  assert.equal(similar(past, 'Explaining the water cycle for kids').length, 1);
  assert.equal(similar(past, 'The French Revolution').length, 0);
});

test('duplicate detection works for non-Latin text', () => {
  assert.equal(similar([{topic: 'सौर मंडल'}], 'सौर मंडल').length, 1);
});

test('platforms choose the video shapes', () => {
  assert.deepEqual(formatsFor({platforms: ['youtube', 'linkedin']}), ['landscape', 'portrait']);
  assert.deepEqual(formatsFor({}), ['portrait']);
});

test('publication text is read by heading', () => {
  assert.deepEqual(sections('## Title\nA\n\n## Tags\nb, c\n'), {Title: 'A', Tags: 'b, c'});
});

test('timeline follows the narration and rejects stale audio', () => {
  const spec = {scenes: [{id: 'a', template: 'closing', say: ['Hello there.'], props: {}}]};
  const narration = {scenes: {a: [{say: 'Hello there.', file: 'a.wav', seconds: 2, cues: [{text: 'Hello there.', start: 0, end: 2}]}]}};
  const timing = {leadSeconds: 0.5, gapSeconds: 0.5, tailSeconds: 1};
  const {scenes, frames} = buildTimeline(spec, narration, 30, timing);
  assert.equal(frames, 113);
  assert.equal(momentFrame(scenes[0], 'Hello', 30), 15);
  assert.throws(() => buildTimeline({scenes: [{...spec.scenes[0], say: ['Changed.']}]}, narration, 30, timing), /out of date/);
});

test('validation catches a missing source and an unknown template', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-'));
  writeFileSync(path.join(dir, 'project.json'), JSON.stringify({title: 't', subject: 's', audience: 'a', language: 'en'}));
  writeFileSync(path.join(dir, 'episode.json'), JSON.stringify({episode: 'x', take: 'v1', scenes: [{id: 'a', template: 'nope'}]}));
  const {problems} = validate(dir);
  assert.ok(problems.some((p) => p.includes('unknown template')));
  assert.ok(problems.some((p) => p.includes('no sources')));
});
