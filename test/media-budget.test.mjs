import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {limitsFromEnv, openLedger} from '../engine/providers/budget.mjs';
import {createSpeaker} from '../engine/providers/speak.mjs';

const temp = (t) => { const dir = mkdtempSync(path.join(os.tmpdir(), 'df-budget-')); t.after(() => rmSync(dir, {recursive: true, force: true})); return dir; };

test('a budget covers its period, and an unknown period covers everything', (t) => {
  let day = '2026-01-31T12:00:00Z';
  const ledger = openLedger(temp(t), {now: () => day});
  const charge = (period) => ledger.reserve({provider: 'p', kind: 'music', usd: 0.6}, {maxRequestUsd: 1, budgetUsd: 1, period});
  charge('month');
  assert.throws(() => charge('month'), {code: 'BUDGET_EXCEEDED'});
  day = '2026-02-01T00:00:00Z';
  assert.throws(() => charge('total'), {code: 'BUDGET_EXCEEDED'});
  charge('month');
  assert.equal(ledger.spent('month'), 0.6);
  assert.equal(ledger.spent(), 1.2);
  assert.equal(limitsFromEnv({DRISHYAFORGE_MEDIA_BUDGET_PERIOD: 'week'}).period, 'total');
});

test('a render speaker keeps each customer record in its own folder', async (t) => {
  const [first, second, cacheDir] = [temp(t), temp(t), temp(t)];
  // The request fails after it may have been billed, so the charge stays and no sound is written.
  const chain = [{id: 'fake', origin: 'x', model: 'm', remote: false, deliveries: ['conversational'], speed: {min: 1, max: 1}, voiceFor: () => 'v', cost: () => 0.4,
    synthesize: async () => { throw Object.assign(new (await import('../engine/schema.mjs')).EngineError('PROVIDER_FAILED', 'no'), {billable: true}); }}];
  const speak = (ledgerDir) => createSpeaker({env: {DRISHYAFORGE_MEDIA_LEDGER_DIR: ledgerDir, DRISHYAFORGE_MEDIA_BUDGET_USD: '0.5'}, chain, cacheDir}).speak({text: 'hello'});
  assert.equal((await speak(first)).error.code, 'PROVIDER_FAILED');
  assert.equal((await speak(first)).error.code, 'BUDGET_EXCEEDED');
  assert.equal((await speak(second)).error.code, 'PROVIDER_FAILED');
  assert.equal(openLedger(second).spent(), 0.4);
});
