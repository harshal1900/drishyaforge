import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createSpeaker} from '../engine/providers/speak.mjs';

test('a personal voice without consent is refused before anything is synthesised', async () => {
  let sent = 0;
  const provider = {id: 'fake', remote: false, origin: 'local', model: 'm', deliveries: ['conversational'], speed: {min: 1, max: 1},
    voiceFor: () => 'abc', cost: () => 0, synthesize: async () => { sent++; throw new Error('must not be reached'); }};
  const speaker = createSpeaker({env: {DRISHYAFORGE_PERSONAL_VOICES: 'fake:abc'}, chain: [provider], permit: () => false});
  await assert.rejects(speaker.speak({text: 'hello', voice: 'narrator'}), {code: 'RIGHTS_REFUSED'});
  assert.equal(sent, 0);
});
