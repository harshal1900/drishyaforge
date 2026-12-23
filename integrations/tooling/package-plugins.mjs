import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, readdirSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {root, validate} from './validate-packages.mjs';

const versionData = JSON.parse(readFileSync(path.join(root, 'integrations/plugins/versions.json'), 'utf8'));
const version = versionData.version;
const dist = path.join(root, 'integrations/dist');
const fixedDosTime = 0;
const fixedDosDate = ((2024 - 1980) << 9) | (1 << 5) | 1;

const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[i] = c >>> 0;
}
const crc32 = (data) => {
  let c = 0xffffffff;
  for (const byte of data) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function zip(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = entry.data;
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6);
    head.writeUInt16LE(0, 8);
    head.writeUInt16LE(fixedDosTime, 10);
    head.writeUInt16LE(fixedDosDate, 12);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26);
    head.writeUInt16LE(0, 28);
    local.push(head, name, data);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt16LE(0, 10);
    dir.writeUInt16LE(fixedDosTime, 12);
    dir.writeUInt16LE(fixedDosDate, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt16LE(0, 30);
    dir.writeUInt16LE(0, 32);
    dir.writeUInt16LE(0, 34);
    dir.writeUInt16LE(0, 36);
    dir.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, name);
    offset += head.length + name.length + data.length;
  }
  const centralSize = central.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, eocd]);
}

function filesUnder(relDir) {
  const base = path.join(root, relDir);
  const out = [];
  const walk = (current) => {
    for (const item of readdirSync(current, {withFileTypes: true})) {
      const full = path.join(current, item.name);
      if (item.isDirectory()) {
        if (['node_modules', '.git', 'dist'].includes(item.name)) continue;
        walk(full);
      } else if (item.name !== '.DS_Store') {
        out.push({name: path.relative(base, full).split(path.sep).join('/'), full});
      }
    }
  };
  walk(base);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const targets = [
  {id: 'claude-code', prefix: 'integrations/plugins/claude-code'},
  {id: 'chatgpt', prefix: 'integrations/plugins/chatgpt'},
  {id: 'codex', prefix: 'integrations/plugins/codex'},
  {id: 'gemini', prefix: 'integrations/plugins/gemini/drishyaforge'},
  {id: 'mcp-client', prefix: 'integrations/plugins/mcp-client'},
  {id: 'shared', prefix: 'integrations/plugins/shared'},
  {
    id: 'marketplace',
    extra: ['.claude-plugin/marketplace.json', 'integrations/plugins/claude-code', 'docs/PLUGIN_INSTALLATION.md']
  }
];

const result = validate(root);
if (!result.ok) {
  console.error('Refusing to package: validation failed.');
  for (const error of result.errors) console.error('FAIL', error);
  process.exit(1);
}

mkdirSync(dist, {recursive: true});
writeFileSync(path.join(dist, '.gitignore'), '*\n!.gitignore\n');
const artifacts = [];
for (const target of targets) {
  const entries = [];
  if (target.id === 'marketplace') {
    for (const extra of target.extra) {
      const full = path.join(root, extra);
      if (statSync(full).isDirectory()) {
        for (const item of filesUnder(extra)) entries.push({name: item.name, data: readFileSync(item.full)});
      } else entries.push({name: extra, data: readFileSync(full)});
    }
  } else {
    for (const item of filesUnder(target.prefix)) entries.push({name: item.name, data: readFileSync(item.full)});
  }
  const archive = zip(entries);
  const fileName = `drishyaforge-${target.id}-${version}.zip`;
  writeFileSync(path.join(dist, fileName), archive);
  artifacts.push({id: target.id, file: `integrations/dist/${fileName}`, sha256: createHash('sha256').update(archive).digest('hex'), files: entries.length});
}
writeFileSync(path.join(dist, 'checksums.sha256'), artifacts.map((a) => `${a.sha256}  ${path.posix.basename(a.file)}\n`).join(''));
writeFileSync(path.join(dist, 'release-manifest.json'), JSON.stringify({
  version,
  publicBaseline: versionData.publicBaseline,
  deterministic: true,
  artifacts
}, null, 2) + '\n');
for (const a of artifacts) console.log(`${a.file}  ${a.files} files  ${a.sha256.slice(0, 12)}`);
