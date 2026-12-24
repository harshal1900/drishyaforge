import assert from 'node:assert/strict';
import {test} from 'node:test';
import {soundtrack} from '../src/studio/soundtrack.ts';

const props = {episode: 'fixture', take: 'take', video: {audio: {
  music: {enabled: false}, effects: {enabled: true, volume: 0.5},
}}};
const street = {file: 'assets/street.wav', at: [0, 0.2], volume: 1, changes: [{at: 'headphones', volume: 0.25}]};
const song = {file: 'assets/song.wav', at: [0, 0], volume: 0.5};
const scene = {id: 'listen', template: 'closing', from: 3, length: 33, props: {environmentSounds: [street, song]},
  lines: [{at: 3, frames: 30, file: 'voice.wav', cues: [{text: 'Put on', start: 0, end: 0.4}, {text: 'headphones', start: 0.4, end: 1}]}]};
const plan = (tracks) => soundtrack({...props, timed: [{...scene, props: {environmentSounds: tracks}}]}, {}, 30).sounds;

test('effect gains follow local playback time even when seeking backwards', () => {
  const [voice, ambience, continuous] = plan([street, song]);
  assert.equal(voice.volume, 1);
  assert.equal(ambience.from, 12);
  assert.equal(ambience.volume(6), 0.125);
  assert.equal(ambience.volume(5), 0.5);
  assert.equal(ambience.volume(24), 0);
  assert.equal(continuous.from, 6);
  assert.equal(continuous.volume(12), 0.25);
  assert.deepEqual(plan(undefined), [voice]);
  assert.deepEqual(soundtrack({...props, timed: [{...scene, lines: []}]}, {}, 30).sounds, []);
});

test('plain scenes keep default music, narration and template effects', () => {
  const defaults = {music: true, musicVolume: 0.4, duckedVolume: 0.1, effectsVolume: 0.3};
  const hook = {...scene, template: 'hook', props: {turn: 0.2}};
  const {sounds} = soundtrack({...props, video: undefined, timed: [hook]}, defaults, 30);
  assert.deepEqual(sounds.map(s => [s.layer, s.from, s.volume]), [
    ['narration', 6, 1], ['music', 0, 1], ['effects', 12, 0.3], ['effects', 68, 0.3],
  ]);
});

test('reject unsafe paths, invalid levels and missing or out-of-order cues', () => {
  for (const change of [{file: 'assets/../voice.wav'}, {at: [3, 0]}, {at: 'missing'}, {volume: 1.1},
    {changes: [{at: [0, 0.1], volume: 0}]}, {changes: [{at: ['headphones', 1], volume: 0}]}]) {
    assert.throws(() => plan([{...street, ...change}]), /environmentSounds|does not contain/);
  }
});
