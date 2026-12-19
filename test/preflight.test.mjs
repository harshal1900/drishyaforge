import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {preflight} from '../scripts/preflight.mjs';
import {at, publicDir} from '../scripts/lib/studio.mjs';

function fixture(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'df-preflight-'));
  const previous = process.env.DRISHYAFORGE_WORKSPACE;
  process.env.DRISHYAFORGE_WORKSPACE = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.DRISHYAFORGE_WORKSPACE;
    else process.env.DRISHYAFORGE_WORKSPACE = previous;
    rmSync(dir, {recursive: true, force: true});
  });
  const cache = path.join(publicDir(), 'episodes/qa');
  const save = (file, data) => {
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
  };
  const track = {file: 'assets/street.wav', at: [0, 0], changes: [{at: 'headphones', volume: 0.1}], volume: 0.5};
  const beat = {view: 'app', at: [0, 0], shots: [{file: 'episodes/qa/assets/card.svg'}]};
  const scene = {id: 'intro', template: 'story', say: ['Put on your headphones now'], props: {beats: [beat], environmentSounds: [track]}};
  const line = {say: scene.say[0], file: 'voice.wav', seconds: 1, cues: [{text: scene.say[0], start: 0, end: 1.3}]};
  const project = {title: 'QA', audience: 'students', subject: 'audio', language: 'en', duration: {targetSeconds: 3},
    video: {fiction: true, audio: {effects: {enabled: true}}}};
  const write = () => {
    save(path.join(dir, 'project.json'), project);
    save(path.join(dir, 'episode.json'), {episode: 'qa', take: 'v1', scenes: [scene]});
    save(path.join(cache, 'v1/narration.json'), {scenes: {intro: [line]}});
  };
  write();
  // Presence checks only. No audio decoding or image rendering.
  for (const base of [dir, cache]) {
    save(path.join(base, track.file), 'synthetic track');
    save(path.join(base, 'assets/card.svg'), '<svg/>');
  }
  save(path.join(cache, 'v1/voice.wav'), 'synthetic voice');
  return {dir, cache, track, scene, line, beat, project, write,
    check: () => { write(); return preflight(dir).failures.join('\n'); }};
}

test('CLI keeps creative review pending on both technical success and failure', t => {
  const {dir, cache} = fixture(t);
  const run = () => spawnSync(process.execPath, [at('scripts/preflight.mjs'), dir], {encoding: 'utf8'});
  const ok = run();
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /Technical preflight\nPASS\nCreative review pending\n- Watch.*\n- Listen/);
  rmSync(path.join(cache, 'v1/narration.json'));
  const failed = run();
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /FAIL .*narration.json\nCreative review pending/);
});

test('missing voice, enabled music, effect and visual files fail independently of stale copies', t => {
  const {dir, cache, project, check} = fixture(t);
  project.video.audio.music = {enabled: true};
  rmSync(path.join(dir, 'assets/street.wav'));
  rmSync(path.join(cache, 'assets/card.svg'));
  writeFileSync(path.join(cache, 'v1/voice.wav'), '');
  const failures = check();
  for (const name of ['voice.wav', 'music.wav', 'street.wav', 'card.svg']) assert.ok(failures.includes(name), failures);
});

test('checks actual narration, cue existence and boundaries', t => {
  const {track, line, beat, check} = fixture(t);
  track.changes[0].at = 'missing phrase';
  assert.match(check(), /does not contain/);
  track.changes[0].at = ['headphones', 5];
  assert.match(check(), /cues must be in the scene/);
  delete track.changes[0].at;
  assert.match(check(), /expected a narration phrase/);
  track.changes = [];
  beat.at = [2, 0];
  assert.match(check(), /invalid cue/);
  beat.at = ['Put', -1];
  assert.match(check(), /outside scene/);
  beat.at = [0, 0];
  line.cues[0].end = 20;
  assert.match(check(), /out-of-range narration cue/);
  line.cues = [];
  assert.match(check(), /needs duration and narration cues/);
  line.say = 'old script';
  assert.match(check(), /out of date/);
});

test('checks generated effect starts against episode length', t => {
  const {scene, project, check} = fixture(t);
  scene.template = 'hook';
  scene.props = {turn: 1};
  project.video.pacing = {tailSeconds: 0.5};
  assert.match(check(), /Audio cue outside episode/);
});

test('voice-only and silent scenes ignore inactive tracks and code editor labels', t => {
  const {dir, cache, project, scene, check} = fixture(t);
  project.video.audio.effects.enabled = false;
  rmSync(path.join(dir, 'assets/street.wav'));
  scene.props.beats = [{view: 'code', at: [0, 0], code: {file: 'index.ts', code: 'const a = 1;'}}];
  assert.equal(check(), '');
  delete scene.say;
  scene.seconds = 3;
  rmSync(path.join(cache, 'v1/voice.wav'));
  assert.equal(check(), '');
  const {review} = preflight(dir);
  assert.ok(review.some(note => note.includes('duration estimate')));
  assert.ok(review.some(note => note.includes('effects disabled')));
});

test('a recording must point to episode media, not an arbitrary workspace path', t => {
  const {scene, check} = fixture(t);
  scene.template = 'recording';
  scene.props = {file: 'episodes/qa/assets/../project.json'};
  assert.match(check(), /invalid source asset/);
  scene.props.file = 'episodes/other/assets/card.svg';
  assert.match(check(), /Invalid episode asset/);
});
