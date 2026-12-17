import assert from 'node:assert/strict';
import {publicDir} from '../scripts/lib/workspace.mjs';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import os, {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {test} from 'node:test';
import {metadata, profileNames, resolve} from '../scripts/lib/creative.mjs';
import {loadEpisode, readJson} from '../scripts/lib/studio.mjs';
import {validate} from '../scripts/validate.mjs';
import {genres, sceneProblems, sceneTypes} from '../src/registry.ts';
import {stateAt, withSpokenLines} from '../src/studio/dialogue.ts';
import {musicVolume, videoProblems} from '../src/studio/profile.ts';
import {buildTimeline} from '../src/studio/timeline.ts';

const story = () => loadEpisode('examples/slow-seed');
const withVideo = (video, extra = {}) => { const e = story(); return resolve({...e, project: {...e.project, video, ...extra}}); };

test('every profile is valid, covers its genre and leaves music off', () => {
  const seen = new Set();
  for (const name of profileNames()) {
    const profile = readJson(`profiles/${name}.json`);
    assert.deepEqual(videoProblems(profile), [], name);
    assert.equal(profile.name, name);
    assert.equal(profile.audio.music.enabled, false, name);
    assert.deepEqual(sceneProblems(genres[profile.genre], profile.formats), [], name);
    seen.add(profile.genre);
  }
  assert.deepEqual([...seen].sort(), Object.keys(genres).sort());
});

test('profile mistakes are reported in words', () => {
  const bad = withVideo({transition: 'spin', colour: 'red', pacing: {gapSeconds: 60}, captions: {position: 'left'}, audio: {music: {volume: 3}}}).problems.join('\n');
  for (const wanted of [/transition/, /unknown setting "colour"/, /gapSeconds/, /captions/, /music volumes/]) assert.match(bad, wanted);
  assert.throws(() => resolve({...story(), project: {profile: '../secrets'}}), /No profile/);
});

test('layers: the project wins over the profile', () => {
  const r = withVideo({transition: 'cut', style: {colors: {cyan: '#fff'}}}, {voice: {speed: 1.2}, duration: {targetSeconds: 50}});
  assert.equal(r.video.transition, 'cut');
  assert.equal(r.video.style.colors.cyan, '#fff');
  assert.equal(r.video.voice.speed, 1.2);
  assert.equal(r.video.duration.targetSeconds, 50);
  assert.equal(r.video.captions.speakerNames, true);
});

test('the educational example is handled exactly as before', () => {
  const e = loadEpisode('examples/solar-system');
  const r = resolve(e);
  assert.equal(r.plain, true);
  assert.equal(r.spec, e.spec);
  assert.deepEqual(r.formats, ['landscape', 'portrait']);
  assert.deepEqual(validate('examples/solar-system').problems, []);
  const meta = metadata(r, {format: 'portrait', width: 1080, height: 1350, fps: 30, frames: 1800, voiceUsed: 'kokoro'});
  assert.deepEqual([meta.durationSeconds, meta.profile, meta.music], [60, null, 'default']);
});

test('music is used only when asked for, and your own file needs a licence', () => {
  assert.equal(resolve(story()).video.audio.music.enabled, false);
  const on = resolve(story(), {music: 'playful'});
  assert.deepEqual([on.video.audio.music.enabled, on.video.audio.music.track], [true, 'playful']);
  assert.equal(resolve(story(), {music: 'off'}).video.audio.music.enabled, false);
  assert.equal(resolve(loadEpisode('examples/solar-system'), {music: 'off'}).video.audio.music.enabled, false);
  assert.match(withVideo({audio: {music: {enabled: true, track: 'file:assets/song.wav'}}}).problems.join(), /license\.title.*license\.license/);
  assert.match(withVideo({audio: {music: {track: 'file:../song.wav'}}}).problems.join(), /music\.track/);
  const license = {title: 'Song', author: 'Me', source: 'own recording', license: 'CC0'};
  assert.deepEqual(withVideo({audio: {music: {enabled: true, track: 'file:assets/song.wav', license}}}).problems, []);
});

test('music fades and ducks under speech', () => {
  const m = {volume: 0.4, duckedVolume: 0.1, fadeInSeconds: 1, fadeOutSeconds: 1};
  const at = (f) => +musicVolume(f, [[100, 160]], 300, 30, m).toFixed(3);
  assert.deepEqual([at(0), at(60), at(130), at(220), at(299)], [0, 0.4, 0.1, 0.4, 0]);
  assert.equal(musicVolume(0, [], 300, 30, {...m, fadeInSeconds: 0}), 0.4);
});

test('scenes are chosen from the registry and must fit the shape', () => {
  assert.ok(sceneTypes.dialogue.formats.includes('vertical'));
  assert.match(sceneProblems(['story'], ['vertical']).join(), /does not support/);
  assert.match(sceneProblems(['hologram'], ['portrait']).join(), /unknown template/);
});

test('dialogue lines never overlap and speakers are checked', () => {
  const r = resolve(story());
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.formats, ['portrait', 'vertical']);
  assert.equal(r.spec.cast.pip.voice, 'af_heart');
  assert.notEqual(r.spec.cast.pip.voice, r.spec.cast.moss.voice);
  const narration = {scenes: Object.fromEntries(r.spec.scenes.map((s) => [s.id, s.say.map((say) => ({say, file: 'x.wav', seconds: 2, cues: []}))]))};
  const {scenes, frames} = buildTimeline(r.spec, narration, 30, r.video.pacing);
  const spans = scenes.flatMap((s) => s.lines.map((l) => [s.from + l.at, s.from + l.at + l.frames]));
  assert.equal(spans.length, 12);
  spans.slice(1).forEach(([from], i) => assert.ok(from >= spans[i][1]));
  assert.ok(spans.at(-1)[1] < frames);
  const broken = structuredClone(story().spec);
  broken.scenes[0].dialogue[0].who = 'nobody';
  broken.scenes[0].dialogue[1].pose = 'fly';
  const problems = resolve({...story(), spec: broken}).problems.join('\n');
  assert.match(problems, /"nobody" is not on stage/);
  assert.match(problems, /unknown pose "fly"/);
  assert.equal(withSpokenLines(broken).scenes[0].say.length, 4);
});

test('expressions persist, poses last one line, the sprout grows', () => {
  const lines = [{who: 'a', say: '1', expression: 'sad', pose: 'wave', sprout: 0}, {who: 'b', say: '2', react: {a: 'happy'}, sprout: 1}];
  assert.deepEqual(stateAt(lines, ['a', 'b'], 0).state.a, {expression: 'sad', pose: 'wave'});
  assert.deepEqual(stateAt(lines, ['a', 'b'], 1).state.a, {expression: 'happy', pose: 'rest'});
  assert.equal(stateAt(lines, ['a', 'b'], 1).sprout, 1);
});

test('the story validates without sources, and a factual profile does not', () => {
  assert.deepEqual(validate('examples/slow-seed').problems, []);
  const dir = mkdtempSync(path.join(tmpdir(), 'df-'));
  writeFileSync(path.join(dir, 'project.json'), JSON.stringify({title: 't', subject: 's', profile: 'explainer', language: 'en'}));
  writeFileSync(path.join(dir, 'episode.json'), readFileSync('examples/slow-seed/episode.json'));
  assert.match(validate(dir).problems.join(), /no sources/);
});

test('captions-only videos are labelled on screen', () => {
  const r = withVideo(undefined, {voice: {engine: 'none'}});
  assert.ok(r.spec.scenes.every((s) => /no voices/i.test(s.badge)));
  const meta = metadata(r, {format: 'portrait', width: 1080, height: 1350, fps: 30, frames: 30, voiceUsed: 'none'});
  assert.deepEqual(meta.speakers.map((s) => s.voice), [null, null]);
});

test('a scene rendered alone lasts exactly as long as inside the whole video', () => {
  const r = resolve(story());
  const narration = {scenes: Object.fromEntries(r.spec.scenes.map((s) => [s.id, s.say.map((say) => ({say, file: 'x.wav', seconds: 2.13, cues: []}))]))};
  const whole = buildTimeline(r.spec, narration, 30, r.video.pacing);
  const alone = r.spec.scenes.map((s, i) => buildTimeline({...r.spec, scenes: [s]}, narration, 30, r.video.pacing, {first: i === 0, last: i === r.spec.scenes.length - 1}));
  assert.deepEqual(alone.map((t) => t.frames), whole.scenes.map((s) => s.length));
  assert.deepEqual(alone.map((t) => t.scenes[0].lines[0].at), whole.scenes.map((s) => s.lines[0].at));
});

test('narration resumes from its checkpoint without recording finished lines again', () => {
  const name = `checkpoint-test-${process.pid}`;
  const dir = `${publicDir()}/episodes/${name}/v1`;
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'df-'));
  const spec = path.join(tmp, 'episode.json'), project = path.join(tmp, 'project.json');
  writeFileSync(spec, JSON.stringify({episode: name, take: 'v1', scenes: [{id: 'a', template: 'closing', say: ['One line.', 'Another line.'], props: {}}]}));
  writeFileSync(project, JSON.stringify({voice: {engine: 'none'}}));
  const run = () => execFileSync(process.execPath, [fileURLToPath(new URL('../tts/narrate.mjs', import.meta.url)), spec, project], {encoding: 'utf8'});
  try {
    run();
    const takes = JSON.parse(readFileSync(path.join(dir, 'narration.json'), 'utf8')).scenes.a;
    // As after a stop: the first line is checkpointed, the full index was never written.
    writeFileSync(path.join(dir, 'checkpoint.json'), JSON.stringify({[takes[0].file]: takes[0]}));
    rmSync(path.join(dir, 'narration.json'));
    const again = run();
    assert.equal(again.match(/^recorded/gm).length, 1);
    assert.equal(existsSync(path.join(dir, 'checkpoint.json')), false);
  } finally {
    rmSync(path.dirname(dir), {recursive: true, force: true});
    rmSync(tmp, {recursive: true, force: true});
  }
});
