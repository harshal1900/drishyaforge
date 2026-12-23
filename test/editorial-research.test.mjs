// Data only: no media is read or made.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planRequest} from '../engine/brain/index.mjs';
import {planBroll} from '../engine/editorial-broll.mjs';
import {checkResearch, findClaims} from '../engine/editorial-research.mjs';
import {applyOps} from '../engine/ops.mjs';
import {emptyDocument} from '../engine/schema.mjs';

const sources = [{id: 'who', title: 'Water facts', kind: 'official', url: 'https://example.org/w', text: 'About 71 percent of the surface of Earth is covered by water.'},
  {id: 'blog', title: 'A post', text: 'Honey bees visit 100 flowers in one trip, people say.'}];

test('claims are supported only by real quotes that carry their figures', () => {
  const report = checkResearch({sources, claims: [
    {text: 'Water covers 71 percent of Earth.', evidence: [{sourceId: 'who', quote: '71 percent of the surface of Earth is covered by water'}]},
    {text: 'Water covers 90 percent of Earth.', evidence: [{sourceId: 'who', quote: '71 percent of the surface of Earth is covered by water'}]},
    {text: 'Water covers most of Earth.', evidence: [{sourceId: 'who', quote: 'water covers nearly everything on Earth'}]},
    {text: 'Honey bees visit 100 flowers per trip.', evidence: [{sourceId: 'blog', quote: 'Honey bees visit 100 flowers in one trip'}]},
  ]});
  assert.deepEqual(report.research.claims.map((c) => c.status), ['supported', 'unsupported', 'unsupported', 'weak']);
  assert.ok(report.problems.some((p) => p.code === 'QUOTE_NOT_FOUND'));
  assert.equal(report.citations[0].sourceId, 'who');
  assert.equal(report.ready, false);
  assert.deepEqual(findClaims('We love bread. It rises 2.5 times. Come in.'), ['It rises 2.5 times.']);
});

const project = () => {
  const doc = emptyDocument({formats: ['vertical']});
  const rights = {status: 'owned', license: 'OWNED', evidence: {note: 'mine', checkedAt: '2026-01-01'}};
  doc.assets = [
    {id: 'dough', kind: 'image', file: 'sources/a.png', name: 'kneading-dough.png', rights},
    {id: 'oven', kind: 'image', file: 'sources/b.png', name: 'oven.png'},
  ];
  doc.timeline.scenes = ['We knead the dough by hand', 'Then the oven does its work', 'Our bicycle delivers 50 loaves'].map((text, i) => ({
    id: `s${i}`, duration: 4, layers: [{id: `bg${i}`, type: 'color', color: 'background'}], narration: [{id: `n${i}`, text}],
  }));
  return doc;
};

test('b-roll uses only relevant cleared material and asks for the rest', () => {
  const doc = project();
  const plan = planBroll(doc, {catalog: [{kind: 'image', title: 'delivery bicycle', rights: {license: 'CC-BY-NC-4.0'}}]});
  assert.deepEqual(plan.ops.map((o) => [o.sceneId, o.layer.assetId]), [['s0', 'dough']]);
  assert.equal(applyOps(doc, plan.ops).timeline.scenes[0].layers[1].assetId, 'dough');
  assert.deepEqual(plan.requests.map((r) => r.sceneId), ['s1', 's2']);
  assert.equal(plan.moments[2].candidates[0].rights.ok, false);
});

test('the planner answers b-roll and fact checks', async () => {
  const doc = project();
  const broll = await planRequest({project: {doc}, request: 'add b-roll', env: {}});
  assert.equal(broll.ops.length, 1);
  assert.equal(broll.broll.requests.length, 2);
  const facts = await planRequest({project: {doc}, request: 'fact check this', env: {}});
  assert.equal(facts.research.claims.length, 1);
  assert.equal(facts.research.claims[0].status, 'unsupported');
  assert.equal(facts.questions.length, 1);
});
