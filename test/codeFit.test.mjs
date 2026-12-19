import assert from 'node:assert/strict';
import {test} from 'node:test';
import {captionGap, fitPortraitCode} from '../src/studio/codeFit.ts';

test('portrait sizing reserves wrapped terminal rows and keeps short lines large', () => {
  assert.equal(fitPortraitCode('npm test', 968, 430, true).size, 42);
  const command = '$ ' + 'x'.repeat(88);
  const fit = fitPortraitCode(command, 968, 430, true);
  assert.equal(fit.size, 32);
  assert.equal(fit.height, 90 + 3 * 45);
  assert.throws(() => fitPortraitCode(command, 968, fit.height - 1, true), /split/);
});

test('map panel fits its reserved height and clears two caption lines during entry', () => {
  const code = 'const x = 1;\n'.repeat(5);
  const fit = fitPortraitCode(code, 992, 430 - captionGap, false);
  assert.deepEqual(fitPortraitCode(code, 992, fit.height, false), fit);
  for (const [bottom, captionTop] of [[1150, 1170], [1396, 1536 - 24 - 2 * 46 * 1.3]]) {
    assert.ok(bottom - captionGap + 36 < captionTop);
  }
});
