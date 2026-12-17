import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

function requireSafe(ok, reason) {
  if (!ok) throw new Error(reason);
}

export function tool(event, policy = {}) {
  const {tool_name: name, tool_input: input} = event;
  requireSafe(typeof name === 'string' && input && typeof input === 'object', 'Malformed tool input');
  if (name.startsWith('mcp__')) {
    requireSafe(!/^(publish|upload|deploy|submit|approve|release|create_post|send_message|push_files|schedule_post|create_release|publish_release)(_|$)/i.test(name.split("__").at(-1)), 'External action blocked');
    return;
  }
  const cmd = input.command;
  requireSafe(['Bash', 'PowerShell'].includes(name) && typeof cmd === 'string' && cmd.trim(), 'Missing command');
  const normalized = cmd.replace(/["'\x60\\]/g, '').replace(/\s+/g, ' ');
  const gitCommand = /\bgit\s+(?:(?:-C|-c|--git-dir|--work-tree)\s+\S+\s+|--\S+=\S+\s+)*(push|commit)\b/ig;
  for (const match of normalized.matchAll(gitCommand)) {
    requireSafe(match[1].toLowerCase() !== 'push', 'Potential publication blocked');
    const args = normalized.slice(match.index + match[0].length).split(/[;&|]/)[0];
    requireSafe(!/(?:--no-verify|\s-n\b)/.test(args), 'Unsafe commit');
  }
  const external = [
    /\bgh (?:release (?:create|upload|edit)|pr merge)\b/i,
    /\bgh api\b[^;&|]*(?:--method +(?:POST|PUT|DELETE|PATCH)|-X *(?:POST|PUT|DELETE|PATCH)|--(?:field|raw-field|input)|-[fF])\b/,
    /\b(?:npm|pnpm|yarn|bun) (?:run )?(?:publish|deploy|release)\b/i,
    /\b(?:(?:npx|npm run) gh-pages|twine upload|docker push|(?:vercel|netlify|wrangler|firebase) deploy)\b/i,
    /\bpublishing\/cli\.mjs (?:submit|approve|publish|live)\b/i,
    /\bcurl\b[^;&|]*(?: --(?:data|upload|form)| -[dFT]| -X *(?:POST|PUT|PATCH|DELETE)| --request (?:POST|PUT|PATCH|DELETE))\b/
  ];
  requireSafe(!external.some(pattern => pattern.test(normalized)), 'Potential publication blocked. Keep work local.');
  if (policy.blockCoauthors && /\bgit\b[^;&|]*\bcommit\b/i.test(normalized)) {
    requireSafe(!/co-authored-by\s*:/i.test(normalized), 'Co-author blocked by local policy');
  }
}

const secretPattern = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-)[\w-]{16,}|AKIA[A-Z0-9]{16}|["']?\b(?:password|api[_-]?key|secret|access[_-]?token|auth[_-]?token|token)["']?\s*[:=]\s*["']?(?!process\.env\.|os\.getenv\b|import\.meta\.env\.)[\w+/.=-]{8,}/i;
export function message(value, policy = {}) {
  requireSafe(!policy.blockCoauthors || !/^\s*co-authored-by\s*:/im.test(value), 'Single-author commits only');
  requireSafe(!secretPattern.test(value), 'Possible secret in message');
}

export function inspect(file, data) {
  const privatePath = /(^|\/)(workspace|episodes|history|preferences|deliverables|drishyaforge\.local\.json|out|captures|\.env[^/]*|\.npmrc|\.ssh|id_rsa|credentials[^/]*|settings\.local\.json|publish\.json|df-guard\.json)(\/|$)|^(content|public)\/|\.(pem|key|p12|zip)$/i;
  requireSafe(!privatePath.test(file), 'Private path');
  const example = /^examples\/[a-z0-9_-]+\/assets\//i.test(file);
  const bytes = Buffer.from(data);
  const ext = file.split('.').pop().toLowerCase();
  const signatures = new Map([
    ['png','89504e470d0a1a0a'], ['jpg','ffd8ff'], ['jpeg','ffd8ff'], ['gif','47494638'],
    ['webp','52494646'], ['wav','52494646'], ['mp4','66747970'], ['webm','1a45dfa3'],
    ['mp3','494433']
  ]);
  // The project's own approved logo files.
  if (/^assets\/(png|favicon)\/[\w@-]+\.(png|ico)$/i.test(file)) {
    const header = Buffer.from(ext === 'ico' ? '00000100' : '89504e470d0a1a0a', 'hex');
    requireSafe(bytes.subarray(0, header.length).equals(header), 'Invalid media header');
    requireSafe(!secretPattern.test(bytes.toString('latin1')), 'Possible embedded secret');
    return;
  }
  if (example && signatures.has(ext)) {
    const start = ext === 'mp4' ? 4 : 0;
    const header = Buffer.from(signatures.get(ext), 'hex');
    requireSafe(bytes.subarray(start, start + header.length).equals(header), 'Invalid media header');
    if (ext === 'webp' || ext === 'wav') {
      requireSafe(bytes.toString('ascii',8,12) === (ext === 'wav' ? 'WAVE' : 'WEBP'), 'Invalid RIFF type');
    }
    requireSafe(!secretPattern.test(bytes.toString('latin1')), 'Possible embedded secret');
    return;
  }
  requireSafe(!/\.(mp4|mov|webm|mkv|mp3|wav|m4a|png|gif|jpe?g|webp)$/i.test(file) &&
    (example || !/\.(srt|vtt)$/i.test(file)), 'Restricted media');
  data = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  requireSafe(!data.includes('\0') && !secretPattern.test(data), 'Binary or possible secret');
  if (/\.json$/i.test(file)) JSON.parse(data);
  if (/\.[cm]?js$/i.test(file)) {
    execFileSync(process.execPath, ['--check', '--input-type=' + (file.endsWith('.cjs') ? 'commonjs' : 'module')],
      {input: data, stdio: 'pipe', timeout: 5000});
  }
}

export function targets(files) {
  const tests = new Set();
  for (const file of files) {
    if (/^(workflow\/TASKS\.md|tools\/|\.githooks\/|\.claude\/|test\/guard)/.test(file)) tests.add('test/guard.test.mjs');
    if (/^(src\/|scripts\/|config\/|test\/studio|package.*json|tts\/|capture\/)/.test(file)) tests.add('test/studio.test.mjs');
  }
  return [...tests];
}

const git = (...args) => execFileSync('git', args, {encoding: 'utf8', stdio: 'pipe', timeout: 10000});
function localPolicy() {
  const dir = git('-C', process.argv[2] === 'tool' ? process.env.CLAUDE_PROJECT_DIR || '.' : '.', 'rev-parse', '--absolute-git-dir').trimEnd();
  let raw;
  try {
    raw = readFileSync(join(dir, 'df-guard.json'), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw e;
  }
  const policy = JSON.parse(raw);
  requireSafe(policy && typeof policy === 'object' && !Array.isArray(policy) &&
    Object.keys(policy).every(key => ['identity','blockCoauthors'].includes(key)) &&
    (!('identity' in policy) || (typeof policy.identity === 'string' && /^[^<>\r\n]+$/.test(policy.identity) && policy.identity.trim())) &&
    (!('blockCoauthors' in policy) || typeof policy.blockCoauthors === 'boolean'), 'Invalid local policy');
  return policy;
}

function staged() {
  git('diff', '--cached', '--check');
  const rows = git('diff', '--cached', '--raw', '--no-renames', '--no-abbrev', '-z').split('\0');
  const files = [];
  for (let i = 0; i < rows.length - 1; i += 2) {
    const [,mode,,oid,status] = rows[i].split(' ');
    const file = rows[i + 1];
    files.push(file);
    if (status === 'D') continue;
    requireSafe(/^100(644|755)$/.test(mode), 'Unsupported staged mode');
    try {
      const data = execFileSync('git', ['cat-file', 'blob', oid], {stdio: 'pipe', maxBuffer: /^examples\/[a-z0-9_-]+\/assets\//i.test(file) ? 8 * 2 ** 20 : 2 ** 20});
      inspect(file, data);
    } catch {
      throw new Error('Check staged file #' + (i / 2 + 1) + ' for private data, size or syntax');
    }
  }
  const tests = targets(files);
  if (tests.length) {
    git('diff', '--quiet', '--', 'tools', 'test', 'src', 'scripts', 'config', 'package.json', '.claude', '.githooks');
    execFileSync(process.execPath, ['--test', ...tests], {stdio: 'pipe', timeout: 30000});
  }
  console.log(files.length + ' staged paths checked, ' + tests.length + ' test files passed');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2];
  try {
    const policy = localPolicy();
    if (mode === 'tool') tool(JSON.parse(readFileSync(0, 'utf8')), policy);
    else {
      if (policy.identity) for (const role of ['AUTHOR', 'COMMITTER']) {
        requireSafe(git('var', 'GIT_' + role + '_IDENT').startsWith(policy.identity + ' <'), 'Unexpected Git identity');
      }
      if (mode === 'pre-commit') staged();
      else if (mode === 'commit-msg') message(readFileSync(process.argv[3], 'utf8'), policy);
      else throw new Error('Unknown mode');
    }
  } catch (error) {
    console.error(error.constructor === Error && !error.message.startsWith('Command failed') ? error.message : 'Guard failed. Check inputs, unstaged changes and targeted tests.');
    process.exitCode = 2;
  }
}
