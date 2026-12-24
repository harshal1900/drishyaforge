import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const readJSON = (file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));
const walk = (dir) => {
  const base = path.join(root, dir);
  if (!existsSync(base)) return [];
  const out = [];
  for (const entry of readdirSync(base, {withFileTypes: true})) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
      out.push(...walk(rel));
    } else out.push(rel);
  }
  return out;
};

const kebab = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const credentialPattern = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-|xox[baprs]-)[\w-]{16,}|AKIA[A-Z0-9]{16}|["']?\b(?:password|api[_-]?key|secret|access[_-]?token|auth[_-]?token|token)["']?\s*[:=]\s*["']?(?!process\.env\.|os\.getenv\b|\$\{)[\w+/.=-]{8,}/i;

export function validate(base = root) {
  const errors = [];
  const notes = [];
  const file = (p) => path.join(base, p);
  const has = (p) => existsSync(file(p));
  const json = (p) => {
    try { return JSON.parse(readFileSync(file(p), 'utf8')); }
    catch (error) { errors.push(`${p}: invalid JSON (${error.message})`); return null; }
  };
  const checkText = (p) => {
    const data = readFileSync(file(p));
    if (data.includes(0)) { errors.push(`${p}: binary data`); return; }
    const text = new TextDecoder('utf-8', {fatal: false}).decode(data);
    if (credentialPattern.test(text)) errors.push(`${p}: possible embedded credential`);
    for (const match of text.matchAll(/https?:\/\/([^\s"'<>)]+)/g)) {
      const url = match[0];
      if (url.startsWith('http://') && !/^http:\/\/(127\.0\.0\.1|localhost)(?::\d+)?([/"]|$)/.test(url)) {
        errors.push(`${p}: insecure non-loopback URL ${url}`);
      }
    }
  };

  const versions = json('integrations/plugins/versions.json');
  if (!versions) return {ok: false, errors, notes};
  if (typeof versions.version !== 'string' || !versions.version) errors.push('versions.json: missing version');
  const declared = new Map();
  for (const pkg of versions.packages ?? []) {
    if (declared.has(pkg.id)) errors.push(`versions.json: duplicate package id ${pkg.id}`);
    declared.set(pkg.id, pkg);
    if (pkg.version !== versions.version) errors.push(`${pkg.id}: version differs from registry`);
    if (pkg.manifest && !has(pkg.manifest)) errors.push(`${pkg.id}: missing manifest ${pkg.manifest}`);
  }

  const marketplace = json('.claude-plugin/marketplace.json');
  if (marketplace) {
    if (!marketplace.name || !/^[a-z0-9._-]+$/i.test(marketplace.name) || marketplace.name.includes('..')) errors.push('marketplace.json: invalid name');
    if (!/^[a-z0-9._-]+$/i.test(marketplace.name ?? '') || /^claude/i.test(marketplace.name ?? '')) errors.push('marketplace.json: reserved or unsafe name');
    if (!marketplace.owner?.name) errors.push('marketplace.json: missing owner.name');
    const names = new Set();
    for (const entry of marketplace.plugins ?? []) {
      if (!entry.name || !/^[a-z0-9._-]+$/i.test(entry.name)) errors.push(`marketplace: invalid entry name ${entry.name}`);
      if (/^(claude|anthropic|anthropics|cc-plugin)-/i.test(entry.name ?? '')) errors.push(`marketplace: reserved entry name ${entry.name}`);
      if (names.has(entry.name)) errors.push(`marketplace: duplicate entry ${entry.name}`);
      names.add(entry.name);
      const source = entry.source;
      if (typeof source !== 'string' || !source.startsWith('./') || source.includes('..')) {
        errors.push(`marketplace: invalid relative source for ${entry.name}`);
      } else if (!has(path.posix.join(source, '.claude-plugin/plugin.json'))) {
        errors.push(`marketplace: missing plugin manifest at ${source}`);
      }
    }
    if (versions?.version && marketplace.version && marketplace.version !== versions.version) {
      errors.push('marketplace.json: version differs from registry');
    }
  }

  const claude = json(declared.get('claude-code')?.manifest ?? 'integrations/plugins/claude-code/.claude-plugin/plugin.json');
  if (claude) {
    if (!kebab.test(claude.name ?? '')) errors.push('claude plugin.json: name must be kebab-case');
    for (const key of ['version', 'description', 'author']) if (!claude[key]) errors.push(`claude plugin.json: missing ${key}`);
    if (!claude.author?.name) errors.push('claude plugin.json: missing author.name');
    if (versions?.version && claude.version !== versions.version) errors.push('claude plugin.json: version mismatch');
    const rootDir = path.posix.dirname(path.posix.dirname(declared.get('claude-code')?.manifest ?? 'integrations/plugins/claude-code/.claude-plugin/plugin.json'));
    const mcpFile = path.posix.join(rootDir, '.mcp.json');
    const mcp = json(mcpFile);
    if (mcp) {
      for (const [name, server] of Object.entries(mcp.mcpServers ?? {})) {
        if (!server.command || !Array.isArray(server.args)) errors.push(`${mcpFile}: ${name} needs command and args`);
        for (const value of [...(server.args ?? []), ...Object.values(server.env ?? {})]) {
          for (const match of String(value).matchAll(/\$\{user_config\.([a-z0-9_]+)\}/g)) {
            if (!claude.userConfig?.[match[1]]) errors.push(`${mcpFile}: undeclared userConfig ${match[1]}`);
          }
        }
      }
    }
    if (!has(path.posix.join(rootDir, 'skills/drishyaforge/SKILL.md'))) errors.push('claude plugin: missing skill');
  }

  const openai = ['chatgpt', 'codex'];
  for (const id of openai) {
    const pkg = declared.get(id);
    if (!pkg) continue;
    const manifest = json(pkg.manifest);
    if (manifest) {
      if (manifest.$schema !== 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json') errors.push(`${id}: unexpected Agent Plugins schema`);
      if (!kebab.test(manifest.name ?? '')) errors.push(`${id}: name must be kebab-case`);
      if (manifest.version !== versions?.version) errors.push(`${id}: version mismatch`);
      if (!manifest.description) errors.push(`${id}: missing description`);
    }
    const configNames = id === 'chatgpt' ? [pkg.mcpConfig] : [pkg.mcpConfig, '.mcp.json'].filter(Boolean);
    for (const configName of configNames) {
      const configPath = configName.startsWith('integrations/') ? configName : path.posix.join(path.posix.dirname(pkg.manifest), configName);
      if (!has(configPath)) { errors.push(`${id}: missing ${configPath}`); continue; }
      const cfg = json(configPath);
      if (!cfg?.mcpServers?.drishyaforge) errors.push(`${configPath}: missing drishyaforge server`);
      for (const server of Object.values(cfg?.mcpServers ?? {})) {
        if (server.type === 'stdio' || server.command) {
          const launcher = (server.args ?? []).find((a) => String(a).includes('launcher.mjs'));
          if (!launcher) errors.push(`${configPath}: stdio server must use launcher.mjs`);
          else {
            const resolved = launcher.replace('${PLUGIN_ROOT}', path.posix.dirname(pkg.manifest));
            if (!has(resolved)) errors.push(`${configPath}: launcher not found at ${resolved}`);
          }
        } else if (server.url && !/^https:\/\/mcp\.example\.invalid\//.test(server.url)) {
          errors.push(`${configPath}: unknown remote URL ${server.url}`);
        }
      }
    }
    if (!has(path.posix.join(path.posix.dirname(pkg.manifest), 'skills/drishyaforge/SKILL.md'))) errors.push(`${id}: missing skill`);
  }
  if (has('integrations/plugins/codex/.codex-plugin/plugin.json')) {
    const compat = json('integrations/plugins/codex/.codex-plugin/plugin.json');
    if (compat?.version !== versions?.version) errors.push('codex compatibility manifest: version mismatch');
  }
  const remoteExample = json('integrations/plugins/chatgpt/mcp.remote.example.json');
  if (remoteExample) {
    const server = remoteExample.mcpServers?.drishyaforge;
    if (server?.type !== 'streamable-http' || !/^https:\/\/mcp\.example\.invalid\//.test(server?.url ?? '')) {
      errors.push('chatgpt remote example: must be a streamable-http example.invalid placeholder');
    }
  }

  const geminiPkg = declared.get('gemini');
  const geminiManifest = geminiPkg ? json(geminiPkg.manifest) : null;
  if (geminiManifest) {
    const dir = path.posix.basename(path.posix.dirname(geminiPkg.manifest));
    if (geminiManifest.name !== dir) errors.push(`gemini-extension.json: name must match directory (${dir})`);
    if (geminiManifest.version !== versions?.version) errors.push('gemini-extension.json: version mismatch');
    if (!has(path.posix.join(path.posix.dirname(geminiPkg.manifest), geminiManifest.contextFileName ?? 'GEMINI.md'))) errors.push('gemini: missing context file');
    const declaredEnv = new Set((geminiManifest.settings ?? []).map((s) => s.envVar));
    for (const required of ['DRISHYAFORGE_HOME', 'DRISHYAFORGE_WORKSPACE']) {
      if (!declaredEnv.has(required)) errors.push(`gemini-extension.json: settings must declare ${required}`);
    }
    const server = geminiManifest.mcpServers?.drishyaforge;
    if (!server?.args?.some((a) => String(a).includes('launcher.mjs'))) errors.push('gemini-extension.json: MCP server must use launcher.mjs');
    if (!has(path.posix.join(path.posix.dirname(geminiPkg.manifest), 'launcher.mjs'))) errors.push('gemini: missing launcher.mjs');
    if (!has(path.posix.join(path.posix.dirname(geminiPkg.manifest), 'skills/drishyaforge/SKILL.md'))) errors.push('gemini: missing skill');
  }

  const canonical = [
    'skills/drishyaforge/SKILL.md',
    ...walk('skills/drishyaforge/references')
  ];
  const launcherTemplate = 'integrations/tooling/templates/launcher.mjs';
  const copies = [];
  for (const pkg of ['claude-code', 'chatgpt', 'codex', 'gemini/drishyaforge', 'mcp-client']) {
    copies.push(...canonical.map((p) => [p, `integrations/plugins/${pkg}/${p}`]));
    if (pkg !== 'claude-code') copies.push([launcherTemplate, `integrations/plugins/${pkg}/launcher.mjs`]);
  }
  copies.push(...canonical.map((p) => [p, `integrations/plugins/shared/${p.slice('skills/drishyaforge/'.length)}`]));
  for (const [source, target] of copies) {
    if (!has(target)) { errors.push(`parity: missing ${target}`); continue; }
    if (readFileSync(file(source)).compare(readFileSync(file(target))) !== 0) errors.push(`parity: ${target} differs from ${source}`);
  }
  if (!has('integrations/plugins/shared/AGENTS.md') || !has('integrations/plugins/shared/CLAUDE.md')) errors.push('shared: missing AGENTS.md or CLAUDE.md');

  const workflowFiles = walk('.github/workflows').filter((p) => p.endsWith('.yml') || p.endsWith('.yaml'));
  const acceptance = workflowFiles.find((p) => p.includes('acceptance'));
  if (!acceptance) errors.push('cloud: missing manual acceptance workflow');
  else {
    const text = readFileSync(file(acceptance), 'utf8');
    if (!/workflow_dispatch:/.test(text)) errors.push(`${acceptance}: missing workflow_dispatch`);
    if (/\b(push|pull_request):/.test(text)) errors.push(`${acceptance}: must not trigger on push or pull_request`);
    if (!/actions\/upload-artifact@v4/.test(text)) errors.push(`${acceptance}: missing artifact upload`);
    if (!/actions\/cache@v4/.test(text)) errors.push(`${acceptance}: missing cache configuration`);
  }
  const devcontainer = json('.devcontainer/devcontainer.json');
  if (devcontainer) {
    // As the dev container specification reads it: from devcontainer.json's folder, not from the build context.
    const dockerfile = devcontainer.build?.dockerfile;
    if (!dockerfile || !has(path.posix.join('.devcontainer', dockerfile))) errors.push('devcontainer: missing Dockerfile');
    if (!has('integrations/cloud/Dockerfile')) errors.push('cloud: missing integrations/cloud/Dockerfile');
  }
  for (const notebook of ['integrations/cloud/colab/drishyaforge_acceptance.ipynb', 'integrations/cloud/kaggle/drishyaforge_acceptance.ipynb']) {
    const nb = json(notebook);
    if (nb && (!Array.isArray(nb.cells) || !nb.cells.length)) errors.push(`${notebook}: empty or invalid notebook`);
  }

  for (const dir of ['.claude-plugin', 'integrations', '.devcontainer']) {
    for (const p of walk(dir)) {
      if (p.endsWith('.zip')) errors.push(`${p}: archives must not be committed`);
      if (p === 'integrations/tooling/validate-packages.mjs') continue;
      if (/\.(json|toml|mjs|md|sh|yml|yaml|ipynb)$/.test(p)) checkText(p);
    }
  }
  notes.push(`${declared.size} packages at ${versions.version}; ${copies.length} parity checks`);
  return {ok: errors.length === 0, errors, notes};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = validate(root);
  if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
  else {
    for (const note of result.notes) console.log('INFO', note);
    for (const error of result.errors) console.error('FAIL', error);
    console.log(result.ok ? 'Package validation passed.' : `${result.errors.length} validation error(s).`);
  }
  process.exitCode = result.ok ? 0 : 1;
}
