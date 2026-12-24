// Line breaking and joining for Chinese, Japanese and Korean, beside Latin text. No drawing and no media.
import assert from 'node:assert/strict';
import test from 'node:test';
import {parseTimings, alignWords} from '../engine/audio/word-timings.mjs';
import {parseTranscript} from '../engine/media/transcript.mjs';
import {splitNarration} from '../engine/narration-edit.mjs';
import {emptyDocument} from '../engine/schema.mjs';
import {breakLines, joinText, textUnits, textWidth} from '../engine/text-break.mjs';
import {captionCues, toSrt} from '../engine/timing.mjs';
import {layerFrames} from '../src/timeline/boxes.ts';
import {cutWord} from '../src/timeline/direction.ts';
import {breakStyle, captionText, fitText, wrapCues} from '../src/timeline/layout.ts';
import {words} from '../src/timeline/motion.ts';

const japanese = '今日は「東京タワー」に行きました。とても楽しかったです！ちょっと待ってください。';
const chinese = '我们今天学习（中文）换行规则，然后继续……“好的”，他说。';

test('lines never start with closing punctuation or small kana, nor end with opening punctuation', () => {
  for (const text of [japanese, chinese]) for (let perLine = 6; perLine <= 24; perLine++) {
    const lines = breakLines(text, perLine);
    assert.equal(lines.join(''), text);
    for (const line of lines) {
      assert.doesNotMatch(line, /^[、。，！？）」”…ょっゃゅー]/u, `${perLine}: ${lines}`);
      assert.doesNotMatch(line, /[（「“]$/u, `${perLine}: ${lines}`);
      assert.ok(textWidth(line) <= perLine + 1e-9 || textUnits(line).length === 1, `${perLine}: ${line}`);
    }
  }
});

test('Korean breaks only at spaces, and Latin words inside Chinese stay whole', () => {
  const korean = '안녕하세요 여러분 오늘은 韓國의 날씨를 알아봅니다';
  for (const line of breakLines(korean, 12)) for (const word of line.split(' ')) assert.ok(korean.split(' ').includes(word), word);
  assert.deepEqual(textUnits('학교에서').map((u) => u.text), ['학교에서']);
  const mixed = breakLines('我们使用DrishyaForge引擎制作视频', 10);
  assert.ok(mixed.some((line) => line.includes('DrishyaForge')), String(mixed));
  assert.deepEqual(breakLines('plain words wrap as before', 12), ['plain words', 'wrap as', 'before']);
});

test('graphemes and surrogate pairs are never divided', () => {
  const rare = '𠮷野家で👨‍👩‍👧‍👦と食事';
  const lines = breakLines(rare, 3);
  assert.equal(lines.join(''), rare);
  assert.ok(lines.some((l) => l.includes('👨‍👩‍👧‍👦')));
  assert.ok(lines.every((l) => l.isWellFormed()));
  assert.deepEqual(cutWord('👨‍👩‍👧x', 2), ['👨‍👩‍👧', 'x']);
  assert.equal(textWidth('，。'), 3.6);
  assert.equal(textWidth('ｱｲ'), 2);
});

test('captions, layout estimates and drawn words share the rules', () => {
  const long = japanese.repeat(3);
  const cues = wrapCues([{start: 0, end: 12, text: long}], 16);
  assert.ok(cues.length > 1);
  assert.equal(cues.map((c) => c.text).join(''), long);
  for (const cue of cues) assert.ok(captionText(cue.text, 16).split('\n').length <= 2, cue.text);
  assert.equal(captionText('left to the browser', 8), 'left to the browser');
  assert.ok(fitText(japanese, {w: 800, h: 400}, 80) > 20, 'a sentence without spaces is not one unbreakable word');
  assert.deepEqual(breakStyle('hello'), {});
  assert.deepEqual(breakStyle('안녕'), {wordBreak: 'keep-all'});
  const list = words('今日は東京タワーです。', ['東京']);
  assert.equal(list.map((w) => w.word).join(''), '今日は東京タワーです。');
  assert.ok(list.every((w) => !w.space) && list.some((w) => w.highlighted && w.word.includes('東京')));
  assert.deepEqual(words('one two', ['two']), [{word: 'one', highlighted: false, space: true}, {word: 'two', highlighted: true, space: true}]);
});

test('transcript words and subtitle lines are joined without spaces in Chinese and Japanese only', () => {
  assert.equal(joinText(['こんにちは', '世界', '。']), 'こんにちは世界。');
  assert.equal(joinText(['你好', '，', '世界']), '你好，世界');
  assert.equal(joinText(['안녕', '하세요']), '안녕 하세요');
  assert.equal(joinText(['Hello', 'world.']), 'Hello world.');
  const said = [['私', 0, 0.3], ['は', 0.3, 0.5], ['学生', 0.5, 1], ['です', 1, 1.4], ['。', 1.4, 1.5]].map(([text, start, end]) => ({text, start, end}));
  const [segment] = parseTranscript(JSON.stringify(said), 'json');
  assert.equal(segment.text, '私は学生です。');
  assert.equal(parseTranscript('1\n00:00:00,000 --> 00:00:02,000\n我们今天\n学习中文\n', 'srt')[0].text, '我们今天学习中文');
  const doc = {...emptyDocument(), assets: [], timeline: {fps: 30, scenes: [{id: 's', duration: 2, layers: [{id: 'v', type: 'video', assetId: 'a'}]}]}, transcripts: {a: {segments: [segment]}}};
  assert.match(toSrt(captionCues(doc)), /\n私は学生です。\n/);
});

test('narration and timing files without spaces are divided at words', () => {
  const {first, second} = splitNarration([{id: 'l', text: '今日はいい天気ですね。散歩に行きましょう。'}], 8, 1);
  assert.ok(first[0].text && second[0].text);
  assert.equal(first[0].text + second[0].text, '今日はいい天気ですね。散歩に行きましょう。');
  const timed = parseTimings('WEBVTT\n\n00:00.000 --> 00:02.000\n我们学习中文\n');
  assert.ok(timed.length > 1 && timed.every((w) => w.approximate));
  assert.equal(alignWords('我们学习中文', timed).coverage, 1);
});

test('the layout check reports the caption as drawn, overflowing text and graphics past the edges', () => {
  const doc = {...emptyDocument(), assets: [], timeline: {fps: 30, scenes: [{id: 's', duration: 4, narration: [{id: 'n', text: japanese, seconds: 4}], layers: [
    {id: 'fits', type: 'title', text: '見出し'},
    {id: 'big', type: 'text', text: japanese, style: {size: 200}},
    {id: 'wide', type: 'title', text: 'Wide', scale: 6},
  ]}]}};
  const view = layerFrames(doc, {format: 'vertical', time: 2, size: {width: 1080, height: 1920}});
  assert.ok(view.caption.lines.length <= 2 && view.caption.lines.join('') === view.caption.text);
  const by = Object.fromEntries(view.layers.map((l) => [l.layerId, l]));
  assert.deepEqual([by.fits.textOverflow, by.fits.outsideSafe, by.big.textOverflow], [false, false, true]);
  assert.deepEqual([by.wide.outsideSafe, by.wide.coversCaption], [true, true]);
});
