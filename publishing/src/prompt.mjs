import {createInterface} from 'node:readline';

export const ask = (question, {hidden = false} = {}) => new Promise((resolve) => {
  const rl = createInterface({input: process.stdin, output: process.stdout, terminal: true});
  rl.question(question, (answer) => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer); });
  if (hidden) {
    rl._writeToOutput = () => {};
    process.stdout.write(question);
  }
});
