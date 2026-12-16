// Mock email: messages are written to an outbox folder and never leave the computer.
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';

export const createNotifiers = (home) => ({
  'mock-email': {
    send: async ({subject, text}) => {
      const outbox = path.join(home, 'outbox');
      mkdirSync(outbox, {recursive: true});
      writeFileSync(path.join(outbox, `${process.hrtime.bigint()}.txt`), `MOCK EMAIL (not sent)\nSubject: ${subject}\n\n${text}\n`);
    },
  },
});
// A real Gmail or WhatsApp notifier would add an entry here with the same send({subject, text}) shape. Neither exists yet.
