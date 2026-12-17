// Read fixed headings only. Never interpret user input as a file path or shell command.
import {readFileSync} from 'node:fs';
const guide = readFileSync(new URL('../workflow/TASKS.md', import.meta.url), 'utf8');
const sections = new Map(guide.split(/^## /m).slice(1).map(part => {
  const [title, ...body] = part.split('\n');
  return [title.toLowerCase(), '## ' + title + '\n' + body.join('\n').trim()];
}));
const requested = [...new Set(process.argv.slice(2).map(key => key.toLowerCase()))];
if (!requested.length || requested.some(key => !sections.has(key))) {
  console.error('Choose stages from ' + [...sections.keys()].join(', '));
  process.exitCode = 1;
} else {
  console.log(requested.map(key => sections.get(key)).join('\n\n'));
}
