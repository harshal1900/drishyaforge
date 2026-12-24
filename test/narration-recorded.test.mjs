// Cutting recorded narration at measured word gaps: offsets, words, mix arguments and stale takes. No media.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ffmpegMixArgs} from '../engine/audio/ffmpeg-mix.mjs';
import {planMix} from '../engine/audio/plan.mjs';
import {legacyScene} from '../engine/legacy-layer.mjs';
import {parseTranscript} from '../engine/media/transcript.mjs';
import {cutNarration, freshenTake, splitNarration, trimNarration} from '../engine/narration-edit.mjs';
import {applyOps} from '../engine/ops.mjs';
import {sceneMouthCues} from '../engine/rig-mouth.mjs';
import {emptyDocument, validateDocument} from '../engine/schema.mjs';
import {captionCues, sourceTimeMap, toSrt} from '../engine/timing.mjs';

const code = {code: 'OP_INVALID'};
const word = (text, start, end, extra) => ({text, start, end, ...extra});
// "one two three four": words 0.2-0.6, 0.8-1.2, 1.6-2.0, 2.4-2.8 of a 3 s take.
const words = [word('one', 0.2, 0.6), word('two', 0.8, 1.2), word('three', 1.6, 2), word('four', 2.4, 2.8)];
const transcripts = {take: {segments: [{start: 0.2, end: 2.8, text: 'one two three four', words}]}};
const assets = [{id: 'take', kind: 'audio', file: 'sources/take.wav', duration: 3}];
const line = {id: 'a', text: 'One two, three four.', assetId: 'take', seconds: 3, pauseAfter: 0.1};
const given = {assets, transcripts};

test('a split at a word gap gives each half its part of the recording', () => {
  const {first, second, warnings} = splitNarration([line], 4, 1.4, given);
  assert.deepEqual(first, [{id: 'a', text: 'One two,', assetId: 'take', seconds: 1.4, out: 1.4}]);
  assert.deepEqual(second, [{id: 'a-b', text: 'three four.', assetId: 'take', seconds: 1.6, pauseAfter: 0.1, in: 1.4, at: 0}]);
  assert.deepEqual(warnings, []);
  // The second half divides again, still in seconds of the file.
  const again = splitNarration(second, 2.6, 0.8, given);
  assert.deepEqual(again.first.map((l) => [l.text, l.in, l.out, l.seconds]), [['three', 1.4, 2.2, 0.8]]);
  assert.deepEqual(again.second.map((l) => [l.text, l.in, l.out, l.seconds]), [['four.', 2.2, undefined, 0.8]]);
});

test('a cut inside a word or beside a guessed time is refused with the safe points', () => {
  assert.throws(() => splitNarration([line], 4, 1.8, given), (e) => e.code === 'OP_INVALID' && /safe points: 0, 0\.7, 1\.4, 2\.2, 3 s/.test(e.message));
  const guessed = {take: {segments: [{words: words.map((w) => (w.text === 'three' ? {...w, approximate: true} : w))}]}};
  assert.throws(() => splitNarration([line], 4, 1.4, {assets, transcripts: guessed}), code);
  assert.equal(splitNarration([line], 4, 0.7, {assets, transcripts: guessed}).first[0].text, 'One');
  for (const none of [undefined, {take: {segments: [{start: 0, end: 3, text: 'one two three four'}]}}]) {
    assert.throws(() => splitNarration([line], 4, 1.4, {assets, transcripts: none}), (e) => /no measured word timings/.test(e.message));
  }
  // A word the recording has and the line does not is not cut through either.
  const extra = {take: {segments: [{words: [words[0], words[1], word('um', 1.25, 1.55), words[2], words[3]]}]}};
  assert.throws(() => splitNarration([line], 4, 1.4, {assets, transcripts: extra}), code);
});

test('a guessed time stays marked through a transcript', () => {
  const [segment] = parseTranscript(JSON.stringify({words: [{text: 'a', start: 0, end: 1, approximate: true}]}), 'json');
  assert.equal(segment.words[0].approximate, true);
});

test('a trim keeps the words inside and lists the lost ones', () => {
  assert.throws(() => trimNarration([line], 4, 0.7, 2.2, given), code);
  const {lines, removed} = trimNarration([line], 4, 0.7, 2.2, {...given, allowRemoval: true});
  assert.deepEqual(lines.map((l) => [l.text, l.in, l.out, l.seconds, l.at]), [['two, three', 0.7, 2.2, 1.5, 0]]);
  assert.deepEqual(removed.map((r) => r.text), ['One', 'four.']);
  // Silence alone is not a loss.
  const quiet = trimNarration([{...line, at: 0}], 4, 0.1, 2.9, given);
  assert.deepEqual([quiet.lines[0].in, quiet.lines[0].out, quiet.removed], [0.1, 2.9, []]);
});

test('jump cuts divide a recording between pieces at word gaps only', () => {
  const pieces = cutNarration([line], 4, [1.4, 2], given);
  assert.deepEqual(pieces.map((p) => p.map((l) => [l.id, l.text, l.at, l.in, l.out])),
    [[['a', 'One two,', 0, undefined, 1.4]], [['a-c1', 'three four.', 0, 1.4, undefined]]]);
  assert.throws(() => cutNarration([line], 4, [1.8, 2], given), code);
  assert.throws(() => cutNarration([line], 4, [1.4, 1], given), code);
});

const project = () => {
  const doc = emptyDocument();
  doc.assets = assets;
  doc.transcripts = {take: {source: 'manual', segments: transcripts.take.segments}};
  doc.timeline.scenes = [{id: 's', duration: 4, layers: [], narration: [{...line, at: 0}],
    mouthCues: [{start: 0.2, end: 0.6, viseme: 'oh'}, {start: 1.2, end: 1.8, viseme: 'ee'}]}];
  return doc;
};
const halves = () => applyOps(project(), [{op: 'splitScene', sceneId: 's', at: 1.4}]);

test('a split scene mixes, captions and maps each half from its own part', () => {
  const doc = halves();
  assert.deepEqual(validateDocument(doc), []);
  const plan = planMix(doc);
  assert.deepEqual(plan.tracks.map((t) => [t.id, t.start, t.end, t.in, t.fadeIn > 0, t.fadeOut > 0]),
    [['a', 0, 1.4, 0, false, true], ['a-s-2', 1.4, 3, 1.4, true, false]]);
  const {args} = ffmpegMixArgs(plan, {take: 'take.wav'}, 'out.wav');
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.match(graph, /atrim=start=1\.40*:duration=1\.60*,/);
  assert.match(toSrt(captionCues(doc)), /00:00:01,400 --> 00:00:03,000\nthree four\./);
  assert.deepEqual(sourceTimeMap(doc, 'take').map((s) => [s.lineId, s.sourceFrom, s.sourceTo, s.start, s.end]),
    [['a', 0, 1.4, 0, 1.4], ['a-s-2', 1.4, 3, 1.4, 3]]);
  assert.deepEqual(doc.timeline.scenes.map((s) => s.mouthCues.map((c) => [c.start, c.end])), [[[0.2, 0.6], [1.2, 1.4]], [[0, 0.4]]]);
});

test('mouth timings count from the start of the file', () => {
  const [, second] = halves().timeline.scenes;
  const scene = {...second, speakerId: 'kai', layers: [{id: 'c', type: 'character', actorId: 'kai'}]};
  const {cues} = sceneMouthCues(scene, {'a-s-2': words});
  assert.equal(cues[0].start, 0.2);
  assert.ok(cues.every((c) => c.start >= 0 && c.end <= 1.6));
});

test('changing the words or the recording of a half drops its offsets', () => {
  const doc = halves();
  const change = (changes) => applyOps(doc, [{op: 'updateNarration', sceneId: 's-2', lineId: 'a-s-2', changes}]).timeline.scenes[1].narration[0];
  assert.deepEqual([change({volume: 0.5}).in, change({text: 'Three, four!'}).in], [1.4, 1.4]);
  assert.deepEqual(change({text: 'five six'}), {id: 'a-s-2', text: 'five six', pauseAfter: 0.1, at: 0});
  const retaken = freshenTake({id: 'x', text: 'y', assetId: 'take', seconds: 1.6, in: 1.4}, {id: 'x', text: 'y', assetId: 'new', seconds: 1.6, in: 1.4});
  assert.deepEqual(retaken, {id: 'x', text: 'y', assetId: 'new'});
  const set = applyOps(doc, [{op: 'setNarration', sceneId: 's-2', lines: [{...doc.timeline.scenes[1].narration[0], text: 'other'}]}]);
  assert.equal(set.timeline.scenes[1].narration[0].assetId, undefined);
});

test('offsets need a recording and a length', () => {
  const doc = project();
  const length = doc.assets.find((a) => a.id === 'take').duration;
  assert.ok(length > 0);
  Object.assign(doc.timeline.scenes[0].narration[0], {in: length, out: undefined});
  assert.ok(validateDocument(doc).some((p) => p.path.endsWith('.in')));
  Object.assign(doc.timeline.scenes[0].narration[0], {in: 2, out: 1});
  assert.ok(validateDocument(doc).some((p) => p.path.endsWith('.out')));
  delete doc.timeline.scenes[0].narration[0].assetId;
  assert.ok(validateDocument(doc).some((p) => p.path.endsWith('.seconds')));
});

test('a legacy scene does not stretch stored pieces over part of a take', () => {
  const spec = {template: 't', props: {}, takes: [{say: 'hi', seconds: 3, cues: [{text: 'hi', start: 0, end: 3}]}]};
  const [spoken] = legacyScene(spec, [{line: {id: 'a', text: 'hi', out: 1}, start: 0, end: 1}], 30, 30, 's').lines;
  assert.deepEqual(spoken.cues, [{text: 'hi', start: 0, end: 1}]);
});

test('a speaker name or line cannot add cues to a subtitle file', () => {
  const doc = project();
  doc.brief.captions = {speakerNames: true};
  doc.cast = [{id: 'kai', name: `Kai\n\n9\n00:00:00,000 --> 00:00:09,000\n${'x'.repeat(200)}`}];
  Object.assign(doc.timeline.scenes[0].narration[0], {speakerId: 'kai', text: 'one\n \n2 --> 3'});
  const cues = captionCues(doc);
  assert.ok(cues[0].speaker.length <= 60 && !cues[0].speaker.includes('\n'));
  const srt = toSrt(cues);
  assert.equal(srt.split('-->').length, 2);
  assert.ok(!srt.trim().includes('\n\n'));
});

test('a recording of unknown length is not cut', () => {
  const short = {id: 'a', text: 'One two, three four.', assetId: 'take'};
  const unmeasured = [{...assets[0], duration: undefined}];
  assert.throws(() => splitNarration([short], 4, 0.7, {assets: unmeasured, transcripts}), code);
});

test('a part cannot be made longer than its offsets', () => {
  const doc = halves();
  assert.throws(() => applyOps(doc, [{op: 'updateNarration', sceneId: 's', lineId: 'a', changes: {seconds: 3}}]), {code: 'VALIDATION_FAILED'});
});
