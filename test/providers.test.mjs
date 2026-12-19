import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, test} from 'node:test';
import {mediaProblems} from '../scripts/lib/media.mjs';
import {png} from '../scripts/lib/png.mjs';
import {listProviders, registerProvider, runProvider, unregisterProvider} from '../scripts/lib/providers.mjs';

let dir;
const opts = () => ({episodeDir: dir, episode: 'ep'});
const prov = {title: 't', author: 'a', source: 's', license: 'CC0', origin: 'generated'};
const registered = [];
const reg = (p) => { registerProvider(p); registered.push(p.id); };
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'df-prov-')); });
afterEach(() => { while (registered.length) unregisterProvider(registered.pop()); });
const code = async (promise) => promise.then(() => 'no error', (e) => e.code);
const ok = {kind: 'image', id: 'ok', run: ({name, destination}) => { writeFileSync(path.join(destination, `${name}.png`), png(4, 2, [1, 2, 3])); return {files: [{path: `${name}.png`}], provenance: prov}; }};

test('the fixture provider needs no credentials and its output passes the media checks', async () => {
  assert.ok(listProviders().some((p) => p.id === 'fixture-image' && p.capabilities.synthetic));
  const env = {...process.env}; for (const k of Object.keys(process.env)) if (/KEY|TOKEN|SECRET/i.test(k)) delete process.env[k];
  try {
    const r = await runProvider('fixture-image', {name: 'sky', prompt: 'a blue sky', settings: {width: 32, height: 18}}, opts());
    assert.deepEqual(r.files.map((f) => [f.path, f.width, f.height, f.mediaType]), [['assets/sky.png', 32, 18, 'image/png']]);
    assert.match(r.files[0].sha256, /^sha256:[0-9a-f]{64}$/);
    const records = JSON.parse(readFileSync(path.join(dir, 'assets', 'provenance.json'), 'utf8')).files;
    assert.equal(records['assets/sky.png'].provider, 'fixture-image');
    assert.equal(records['assets/sky.png'].origin, 'generated');
    // the same check a supplied picture gets, run again independently
    const spec = {episode: 'ep', scenes: [{id: 's', template: 'story', props: {beats: [{view: 'media', layers: [{file: 'episodes/ep/assets/sky.png', width: 32, height: 18}]}]}}]};
    assert.deepEqual(mediaProblems(spec, dir), []);
    assert.equal(readdirSync(path.join(dir, 'assets')).filter((f) => f.startsWith('.stage')).length, 0, 'staging is cleaned up');
  } finally { Object.assign(process.env, env); }
});

test('the fixture is deterministic for the same request', async () => {
  const a = await runProvider('fixture-image', {name: 'a', prompt: 'x'}, opts());
  const b = await runProvider('fixture-image', {name: 'b', prompt: 'x'}, opts());
  const c = await runProvider('fixture-image', {name: 'c', prompt: 'y'}, opts());
  assert.equal(a.files[0].sha256, b.files[0].sha256);
  assert.notEqual(a.files[0].sha256, c.files[0].sha256);
});

test('records from earlier assets are kept and an existing file is never overwritten', async () => {
  mkdirSync(path.join(dir, 'assets'));
  writeFileSync(path.join(dir, 'assets', 'mine.png'), 'precious');
  writeFileSync(path.join(dir, 'assets', 'provenance.json'), JSON.stringify({files: {'assets/mine.png': {note: 'kept'}}}));
  await runProvider('fixture-image', {name: 'new'}, opts());
  assert.equal(JSON.parse(readFileSync(path.join(dir, 'assets', 'provenance.json'), 'utf8')).files['assets/mine.png'].note, 'kept');
  assert.equal(await code(runProvider('fixture-image', {name: 'mine'}, opts())), 'OUTPUT_EXISTS');
  assert.equal(readFileSync(path.join(dir, 'assets', 'mine.png'), 'utf8'), 'precious');
});

test('output outside the destination is refused: path escape, absolute path, link', async () => {
  const outside = mkdtempSync(path.join(tmpdir(), 'df-out-'));
  writeFileSync(path.join(outside, 'secret.png'), png(2, 2, [0, 0, 0]));
  reg({kind: 'image', id: 'escape', run: () => ({files: [{path: '../../../escape.png'}], provenance: prov})});
  reg({kind: 'image', id: 'absolute', run: () => ({files: [{path: path.join(outside, 'secret.png')}], provenance: prov})});
  reg({kind: 'image', id: 'link', run: ({destination}) => { symlinkSync(path.join(outside, 'secret.png'), path.join(destination, 'l.png')); return {files: [{path: 'l.png'}], provenance: prov}; }});
  for (const id of ['escape', 'absolute', 'link']) {
    const c = await code(runProvider(id, {name: 'x'}, opts()));
    assert.ok(['OUTPUT_OUTSIDE', 'OUTPUT_MISSING'].includes(c), `${id}: ${c}`);
  }
  assert.ok(existsSync(path.join(outside, 'secret.png')), 'nothing outside was touched');
  assert.deepEqual(readdirSync(path.join(dir, 'assets')), [], 'nothing was left in assets/');
});

test('destination must be inside assets/', async () => {
  assert.equal(await code(runProvider('fixture-image', {name: 'x'}, {...opts(), destination: '../elsewhere'})), 'DESTINATION_OUTSIDE');
  assert.equal(await code(runProvider('fixture-image', {name: 'x'}, {...opts(), destination: '/tmp'})), 'DESTINATION_OUTSIDE');
  const r = await runProvider('fixture-image', {name: 'x'}, {...opts(), destination: 'assets/generated'});
  assert.equal(r.files[0].path, 'assets/generated/x.png');
});

test('bad provider output is rejected and rolled back', async () => {
  const cases = {
    'wrong-type': {run: ({destination}) => { writeFileSync(path.join(destination, 'a.exe'), 'MZ'); return {files: [{path: 'a.exe'}], provenance: prov}; }, expect: 'OUTPUT_TYPE'},
    empty: {run: ({destination}) => { writeFileSync(path.join(destination, 'a.png'), ''); return {files: [{path: 'a.png'}], provenance: prov}; }, expect: 'OUTPUT_TOO_LARGE'},
    'no-files': {run: () => ({files: [], provenance: prov}), expect: 'OUTPUT_INVALID'},
    'no-licence': {run: ({destination}) => { writeFileSync(path.join(destination, 'a.png'), png(2, 2, [0, 0, 0])); return {files: [{path: 'a.png'}], provenance: {...prov, license: ''}}; }, expect: 'PROVENANCE_MISSING'},
    'bad-origin': {run: ({destination}) => { writeFileSync(path.join(destination, 'a.png'), png(2, 2, [0, 0, 0])); return {files: [{path: 'a.png'}], provenance: {...prov, origin: 'stolen'}}; }, expect: 'PROVENANCE_MISSING'},
    'no-size': {run: ({destination}) => { writeFileSync(path.join(destination, 'a.jpg'), 'jpegish'); return {files: [{path: 'a.jpg'}], provenance: prov}; }, expect: 'OUTPUT_INVALID'},
    'lying-type': {run: ({destination}) => { writeFileSync(path.join(destination, 'a.png'), png(2, 2, [0, 0, 0])); return {files: [{path: 'a.png', mediaType: 'video/mp4'}], provenance: prov}; }, expect: 'OUTPUT_TYPE'},
    throws: {run: () => { throw new Error('boom'); }, expect: 'PROVIDER_FAILED'},
  };
  for (const [id, c] of Object.entries(cases)) {
    reg({kind: 'image', id: `bad-${id}`, run: c.run});
    assert.equal(await code(runProvider(`bad-${id}`, {name: 'x'}, opts())), c.expect, id);
  }
  assert.deepEqual(readdirSync(path.join(dir, 'assets')), [], 'no file and no record left behind');
});

test('a failed second file rolls back the first', async () => {
  reg({kind: 'image', id: 'half', run: ({destination}) => { writeFileSync(path.join(destination, 'a.png'), png(2, 2, [0, 0, 0])); return {files: [{path: 'a.png'}, {path: 'missing.png'}], provenance: prov}; }});
  assert.equal(await code(runProvider('half', {name: 'x'}, opts())), 'OUTPUT_MISSING');
  assert.deepEqual(readdirSync(path.join(dir, 'assets')), []);
});

test('credentials in a request, and paid or remote providers, are refused', async () => {
  assert.equal(await code(runProvider('fixture-image', {name: 'x', settings: {apiKey: 'abc'}}, opts())), 'CREDENTIAL_IN_REQUEST');
  assert.equal(await code(runProvider('fixture-image', {name: 'x', settings: {nested: {Authorization: 'Bearer x'}}}, opts())), 'CREDENTIAL_IN_REQUEST');
  assert.throws(() => registerProvider({...ok, id: 'p', paid: true}), {code: 'PROVIDER_NOT_LOCAL'});
  assert.throws(() => registerProvider({...ok, id: 'r', remote: true}), {code: 'PROVIDER_NOT_LOCAL'});
});

test('registration and request validation', async () => {
  assert.throws(() => registerProvider({kind: 'image', id: 'bad id', run() {}}), {code: 'PROVIDER_INVALID'});
  assert.throws(() => registerProvider({kind: 'audio', id: 'x', run() {}}), {code: 'PROVIDER_INVALID'});
  assert.throws(() => registerProvider({kind: 'image', id: 'fixture-image', run() {}}), /already registered/);
  assert.equal(await code(runProvider('nope', {name: 'x'}, opts())), 'PROVIDER_UNKNOWN');
  assert.equal(await code(runProvider('fixture-image', {name: '../x'}, opts())), 'REQUEST_INVALID');
});

test('an error message from an adapter has credential values hidden', async () => {
  process.env.DF_FAKE_API_TOKEN = 'tok-0123456789';
  try {
    reg({kind: 'image', id: 'leaky', run: () => { throw new Error('auth failed for tok-0123456789'); }});
    await assert.rejects(runProvider('leaky', {name: 'x'}, opts()), (e) => e.code === 'PROVIDER_FAILED' && !e.message.includes('tok-0123456789') && e.message.includes('[hidden DF_FAKE_API_TOKEN]'));
  } finally { delete process.env.DF_FAKE_API_TOKEN; }
});
