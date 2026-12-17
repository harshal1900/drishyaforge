// Writes a SYNTHETIC episode of roughly the asked length for timing tests. The words are filler, not facts.
// Usage: node scripts/bench/generate.mjs <minutes>   → episodes/bench-<minutes>min (git-ignored)
import {mkdirSync, writeFileSync} from 'node:fs';
import {at} from '../lib/studio.mjs';

const minutes = Number(process.argv[2]);
if (!(minutes > 0 && minutes <= 10)) throw new Error('Give a length in minutes (up to 10)');
const id = `bench-${minutes}min`;
const things = ['lantern', 'kite', 'compass', 'kettle', 'ladder', 'bicycle', 'window', 'blanket', 'notebook', 'bucket', 'telescope', 'bridge', 'garden gate', 'paper boat', 'clock', 'drum', 'map', 'seed tin', 'bell', 'wheelbarrow', 'umbrella', 'basket', 'mirror', 'swing', 'pebble', 'candle', 'scarf', 'whistle', 'jar', 'rope'];
const backgrounds = ['garden', 'night', 'room', 'plain'];
const line = (who, say, more = {}) => ({who, say, ...more});

const kinds = [
  (n, x) => ({template: 'dialogue', props: {background: backgrounds[n % 4], order: ['pip', 'moss']}, dialogue: [
    line('pip', `Moss, have you seen the ${x} for round ${n}?`, {expression: 'worried', pose: 'point'}),
    line('moss', `I put the ${x} where round ${n} things go.`, {expression: 'neutral', pose: 'think'}),
    line('pip', `That is not a real place, is it?`, {expression: 'surprised', react: {moss: 'worried'}}),
    line('moss', `It is now. I drew a sign for the ${x}.`, {expression: 'happy', pose: 'wave', react: {pip: 'happy'}}),
  ]}),
  (n, x) => ({template: 'story', say: [`Sample section ${n} is about the ${x}.`, `On one side we try it quickly, and on the other we try it carefully.`], props: {beats: [
    {at: [0, 0], heading: `The **${x}**`, view: 'headline', big: `Sample ${n}`, sub: 'synthetic benchmark text'},
    {at: [1, 0], heading: 'Two **ways**', view: 'compare', sides: [{label: 'Quickly', accent: 'amber', points: ['one pass', 'little checking']}, {label: 'Carefully', accent: 'green', points: ['two passes', `look at the ${x}`]}]},
  ]}}),
  (n, x) => ({template: 'story', say: [`Here are the steps for the ${x} in section ${n}.`, `First look, then choose, then check the result.`], props: {beats: [
    {at: [0, 0], heading: 'Three **steps**', view: 'tree', rows: [{depth: 0, label: `The ${x}`, accent: 'cyan'}, {depth: 1, label: 'Look'}, {depth: 1, label: 'Choose'}, {depth: 1, label: 'Check'}]},
    {at: [1, 0], heading: 'Round **trip**', view: 'map', nodes: [{id: 'you', label: 'You'}, {id: 'item', label: `The ${x}`}], messages: [{at: [1, 0.2], from: 'you', to: 'item', label: 'look'}, {at: [1, 0.6], from: 'item', to: 'you', label: 'result'}]},
  ]}}),
];

const scenes = [];
let estimate = 0;
// These short lines were measured at nearly 4 words a second; each line also carries a pause.
for (let n = 1; estimate < minutes * 60 - 6; n++) {
  const scene = {id: `s${String(n).padStart(2, '0')}`, badge: 'Synthetic benchmark', ...kinds[(n - 1) % kinds.length](n, things[(n - 1) % things.length])};
  const said = scene.say ?? scene.dialogue.map((l) => l.say);
  estimate += said.join(' ').split(/\s+/).length / 3.9 + said.length * 0.45;
  scenes.push(scene);
}
scenes.push({id: 'end', template: 'closing', badge: 'Synthetic benchmark', say: ['That is the end of this timing sample.'], props: {headline: 'End of **sample**', takeaway: 'Synthetic content made only to measure rendering.'}});

const dir = at(`episodes/${id}`);
mkdirSync(dir, {recursive: true});
const write = (name, value) => writeFileSync(`${dir}/${name}`, JSON.stringify(value, null, 1) + '\n');
write('project.json', {title: `Synthetic ${minutes}-minute benchmark`, subject: 'render timing', keywords: ['benchmark'], profile: 'explainer', platforms: ['linkedin'],
  duration: {targetSeconds: minutes * 60}, video: {fiction: true, audio: {music: {enabled: true, track: 'calm'}, effects: {enabled: true}}}});
write('episode.json', {episode: id, take: 'v1', cast: {pip: {character: 'pip'}, moss: {character: 'moss'}}, scenes});
console.log(id, `${scenes.length} scenes, about ${Math.round(estimate)} s`);
