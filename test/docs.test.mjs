import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';

// Documentation must not point at files, links or npm scripts that do not exist.
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const markdown = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    if (['node_modules', '.git', 'workspace'].includes(name)) continue;
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) walk(file); else if (file.endsWith('.md')) markdown.push(file);
  }
};
walk('.');

test('markdown links, npm scripts and repository paths resolve', () => {
  const problems = [];
  for (const md of markdown) {
    const text = readFileSync(md, 'utf8');
    for (const [, link] of text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      if (!/^[a-z]+:/i.test(link) && !existsSync(path.join(path.dirname(md), link))) problems.push(`${md}: link ${link}`);
    }
    for (const [, name] of text.matchAll(/npm run (?:-s )?([\w:-]+)/g)) if (!pkg.scripts[name]) problems.push(`${md}: npm run ${name}`);
    for (const [, file] of text.matchAll(/`((?:scripts|docs|src|test|capture|workflow|config|profiles|tts)\/[\w./-]+\.(?:mjs|ts|tsx|md|json))`/g)) {
      if (!existsSync(file) && !existsSync(path.join(path.dirname(md), file))) problems.push(`${md}: path ${file}`);
    }
  }
  assert.deepEqual(problems, []);
});
