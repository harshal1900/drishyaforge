import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {inspect, message, targets, tool} from '../tools/guard.mjs';

test('deny publication and bypasses without blocking local checks', () => {
  const bash = command => tool({tool_name: 'Bash', tool_input: {command}});
  for (const cmd of ['npm publish','git -C . push','gh release create v1','node publishing/cli.mjs submit x',
    'git commit --no-verify','curl -X POST https://invalid.example','echo ok && git "push"']) {
    assert.throws(() => bash(cmd));
  }
  assert.throws(() => tool({tool_name: 'mcp__service__upload', tool_input: {}}));
  assert.throws(() => tool({}));
  bash('npm run validate -- examples/solar-system --publish');
});

test('reject attribution and secret material', () => {
  message('Fix timing');
  message('Fix timing\n\nCo-Authored-By: person');
  assert.throws(() => message('Fix timing\n\nCo-Authored-By: bot', {blockCoauthors:true}));
  for (const data of ['ghp_' + 'a'.repeat(25), 'token=' + 'b'.repeat(15), '\0']) {
    assert.throws(() => inspect('notes.md', data));
  }
});

test('block private paths and invalid syntax', () => {
  for (const file of ['episodes/x.json','x/history/log','preferences/x','.env.local','x.mov','publish/publish.json']) {
    assert.throws(() => inspect(file, '{}'));
  }
  assert.throws(() => inspect('x.json','{'));
  assert.throws(() => inspect('x.mjs','const ='));
  inspect('x.mjs','export const valid = true');
});

test('deduplicate tests and skip prose', () => {
  assert.deepEqual(targets(['README.md']), []);
  assert.deepEqual(targets(['src/foo.ts','scripts/history.mjs']), ['test/studio.test.mjs']);
  assert.equal(targets(['tools/guard.mjs','src/foo.ts']).length, 2);
});

test('Claude command rejects malformed JSON and publication with exit 2', () => {
  const config = JSON.parse(readFileSync('.claude/settings.json'));
  const hook = config.hooks.PreToolUse[0].hooks[0];
  assert.match(hook.command, /tools\/guard.mjs/);
  for (const input of ['{', JSON.stringify({tool_name:'Bash', tool_input:{command:'git push'}})]) {
    assert.equal(spawnSync(process.execPath, ['tools/guard.mjs','tool'], {input}).status, 2);
  }
});

test('inspect actual staged bytes, including spaces in paths, without leaking content', () => {
  const cwd = mkdtempSync(path.join(tmpdir(), 'df-stage-'));
  const env = {...process.env};
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  for (const role of ['AUTHOR','COMMITTER']) {
    env['GIT_' + role + '_NAME'] = 'Example Contributor';
    env['GIT_' + role + '_EMAIL'] = 'fixture@example.invalid';
  }
  const git = (...args) => execFileSync('git', args, {cwd,env,stdio:'pipe'});
  const run = () => spawnSync(process.execPath, [path.resolve('tools/guard.mjs'),'pre-commit'], {cwd,env,encoding:'utf8'});
  try {
    git('init','-q');
    const name = 'sample note.md';
    const file = path.join(cwd,name);
    const fake = 'ghp_' + 'a'.repeat(32);
    writeFileSync(file,fake);
    git('add',name);
    writeFileSync(file,'safe');
    const blocked = run();
    assert.equal(blocked.status,2);
    assert.ok(!blocked.stderr.includes(fake));
    git('add',name);
    assert.equal(run().status,0);
    const policy = path.join(cwd,'.git','df-guard.json');
    writeFileSync(policy, JSON.stringify({identity:'Example Contributor',blockCoauthors:true}));
    assert.equal(run().status,0);
    env.GIT_COMMITTER_NAME = 'other';
    assert.equal(run().status,2);
    env.GIT_COMMITTER_NAME = 'Example Contributor';
    env.GIT_AUTHOR_NAME = 'other';
    assert.equal(run().status,2);
    writeFileSync(policy, JSON.stringify({blockCoauthors:false}));
    assert.equal(run().status,0);
    writeFileSync(policy, '{"identity":false}');
    assert.equal(run().status,2);
  } finally {
    rmSync(cwd,{recursive:true,force:true});
  }
});

test('stage reader limits output and rejects unknown headings', () => {
  const read = (...args) => spawnSync(process.execPath, ['tools/stage.mjs', ...args], {encoding:'utf8'});
  const result = read('qa','QA','resume');
  assert.equal(result.status,0);
  assert.deepEqual(result.stdout.match(/^## .+$/gm), ['## QA','## Resume']);
  assert.equal(read('../private').status,1);
});

test('guard can inspect its own source without an exemption', () => {
  inspect('tools/guard.mjs', readFileSync('tools/guard.mjs','utf8'));
});

test('read-only commands and MCP queries are allowed', () => {
  for (const command of ['git log --grep=push','git diff gh-pages','git commit -m "push docs"',
    'gh api repos/org/repo','curl -f https://example.invalid','git show --no-patch']) {
    tool({tool_name:'Bash',tool_input:{command}});
  }
  tool({tool_name:'mcp__release__list_releases',tool_input:{}});
  inspect('config.js','const token = process.env.API_TOKEN;');
});

test('only public example assets admit recognized binary headers', () => {
  const image = Buffer.from('89504e470d0a1a0a0000000d49484452','hex');
  inspect('examples/solar-system/assets/diagram.png',image);
  inspect('examples/solar-system/assets/orbits.svg',readFileSync('examples/solar-system/assets/orbits.svg'));
  for (const file of ['episodes/x/assets/test.png','examples/x/assets/history/test.png','test.png']) {
    assert.throws(() => inspect(file,image));
  }
  assert.throws(() => inspect('examples/x/assets/test.jpg',image));
  assert.throws(() => inspect('examples/x/assets/test.png',Buffer.concat([image,Buffer.from('ghp_'+'a'.repeat(25))])));
});

test('configured shell hook returns block or neutral without executing event commands', {skip:process.platform==='win32'}, () => {
  const rule = JSON.parse(readFileSync('.claude/settings.json')).hooks.PreToolUse[0];
  const hook = rule.hooks[0];
  assert.equal(hook.onFailure,'block');
  for (const [name,input,status] of [
    ['Bash',{command:'git status'},0],['Bash',{command:'git push'},2],
    ['PowerShell',{command:'npm publish'},2],['mcp__repo__get_release',{},0],
    ['mcp__repo__create_release',{},2]
  ]) {
    assert.match(name,new RegExp(rule.matcher));
    const r = spawnSync('sh',['-c',hook.command],{encoding:'utf8',
      env:{...process.env,CLAUDE_PROJECT_DIR:process.cwd()},
      input:JSON.stringify({hook_event_name:'PreToolUse',tool_name:name,tool_input:input})});
    assert.equal(r.status,status);
    assert.equal(r.stdout,'');
  }
});

import {measure} from '../tools/benchmark.mjs';

test('benchmark uses final usage once and deduplicates tool IDs', () => {
  const trace = [
    {type:'system',subtype:'init',session_id:'a',model:'fixture'},
    {type:'assistant',message:{model:'fixture',content:[{type:'tool_use',id:'read'}]}},
    {type:'assistant',message:{model:'fixture',content:[{type:'tool_use',id:'read'}]}},
    {type:'user',message:{content:[{type:'tool_result',tool_use_id:'read',is_error:true}]}},
    {type:'result',session_id:'a',subtype:'success',is_error:false,usage:{
      input_tokens:10,cache_read_input_tokens:8,cache_creation_input_tokens:2,output_tokens:3}}
  ];
  const run = entries => measure(entries.map(x => JSON.stringify(x)).join('\n'));
  assert.equal(run(trace).totalTokens,23);
  assert.equal(run(trace).requests,1);
  assert.equal(run(trace).errors,1);
  assert.throws(() => run(trace.slice(0,-1)));
  assert.throws(() => run(trace.filter(x => x.type !== 'user')));
  assert.throws(() => run([...trace,trace.at(-1)]));
  delete trace.at(-1).usage.cache_read_input_tokens;
  assert.throws(() => run(trace));
});
