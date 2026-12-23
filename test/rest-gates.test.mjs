// REST routes where a hosted service and the rights report meet. The engine is a stub; nothing runs.
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {test} from 'node:test';
import {ROUTES} from '../api/api.mjs';

const call = (path, body, ctx) => {
  const route = ROUTES.find((r) => r.method === 'POST' && r.pattern.test(path));
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {headers: {'content-type': 'application/json'}});
  return route.handler({...ctx, req, user: {userId: 'u'}}, ...route.pattern.exec(path).slice(1));
};

test('a hosted service never measures motion with the operator\'s programs', async () => {
  const engine = {proposeFraming: () => assert.fail('the analysis must not start')};
  await assert.rejects(call('/api/v1/projects/p/framing', {sceneId: 's', layerId: 'l', analyse: true}, {hosted: true, engine}), {code: 'NOT_ENTITLED'});
});
