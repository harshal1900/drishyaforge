// Storage quotas as reservations across processes, recovery after killed work, and quarantine management. No media.
import assert from 'node:assert/strict';
import {fork, spawn} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync} from 'node:fs';
import {request} from 'node:http';
import {Readable} from 'node:stream';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {streamToFile} from '../api/http.mjs';
import {configure, createApiServer} from '../api/server.mjs';
import {fileState, reserve as reserveModel} from '../engine/brain/state.mjs';
import {openLedger} from '../engine/providers/budget.mjs';
import {createMediaService, projectMedia, pruneVoice} from '../engine/providers/index.mjs';
import {run} from '../engine/cli.mjs';
import {createEngine} from '../engine/index.mjs';
import {folderBytes, REMOTE_LIMITS} from '../engine/limits.mjs';
import {ownedBy, PLACE, startedAt, TAG, tempPrefix} from '../engine/owner.mjs';
import {copyExactly, reservations, reserve} from '../engine/quota.mjs';
import {recover, sweepAtStart} from '../engine/recovery.mjs';
import {tryAcquire} from '../engine/render/lock.mjs';
import {clearWorkDirs, pinned} from '../engine/render/cache.mjs';
import {runJob} from '../engine/worker.mjs';

const temps = [];
const temp = () => { const d = mkdtempSync(path.join(tmpdir(), 'df-storage-')); temps.push(d); return d; };
after(() => temps.forEach((d) => rmSync(d, {recursive: true, force: true})));

const child = fileURLToPath(new URL('./helpers/storage-child.mjs', import.meta.url));
const inspect = async (file) => ({kind: file.endsWith('.mp4') ? 'video' : 'image', width: 2, height: 2, duration: 1, hasAudio: true});
const source = (bytes, fill = 1, extension = 'png') => { const file = path.join(temp(), `a.${extension}`); writeFileSync(file, Buffer.alloc(bytes, fill)); return file; };
const make = (options = {}) => createEngine({dir: temp(), limits: {}, ...options, deps: {inspect, startWorker: () => {}, ...options.deps}});
const project = (engine) => {
  const {id} = engine.createProject({name: 'p', brief: {formats: ['landscape']}});
  engine.applyEdit(id, [{op: 'addScene', scene: {id: 'a', type: 'title', duration: 2, props: {title: 'T'}}}], {baseRevision: 1});
  return id;
};
/** The files of a folder, as paths relative to it. */
const files = (dir, under = '') => (existsSync(path.join(dir, under)) ? readdirSync(path.join(dir, under), {withFileTypes: true}) : [])
  .flatMap((e) => (e.isDirectory() ? files(dir, path.join(under, e.name)) : [path.join(under, e.name).split(path.sep).join('/')]));
const put = (root, relative, bytes = 10) => { const file = path.join(root, relative); mkdirSync(path.dirname(file), {recursive: true}); writeFileSync(file, Buffer.alloc(bytes, 3)); return file; };
/** The id of a process that has exited. */
const deadPid = () => new Promise((resolve) => { const c = spawn(process.execPath, ['-e', '']); c.on('exit', () => resolve(c.pid)); });

test('processes importing at the same moment cannot together exceed a quota', async () => {
  const engine = make();
  const ids = Array.from({length: 6}, () => project(engine));
  const limit = folderBytes(engine.projectDir(ids[0])) * ids.length + 70_000;
  const workers = ids.map((id, i) => fork(child, ['import', path.dirname(engine.projectDir(id)), id, source(20_000, i + 1), String(limit)]));
  const answers = workers.map((w) => new Promise((resolve) => w.on('message', (m) => { if (m !== 'ready') resolve(m); })));
  await Promise.all(workers.map((w) => new Promise((resolve) => w.once('message', resolve))));
  workers.forEach((w) => w.send('go'));
  const said = await Promise.all(answers);
  const tenant = path.dirname(engine.projectDir(ids[0]));
  assert.ok(said.every((s) => s === 'stored' || s === 'QUOTA_EXCEEDED'), said.join());
  assert.ok(said.includes('stored') && said.includes('QUOTA_EXCEEDED'), said.join());
  assert.ok(folderBytes(tenant) <= limit, `${folderBytes(tenant)} > ${limit}`);
  assert.deepEqual(reservations(tenant), []);
  assert.deepEqual(files(tenant).filter((f) => f.includes('.partial') || f.endsWith('.lock')), []);
});

test('bytes another writer lands while the folder is being measured are still counted', () => {
  const tenantDir = temp(), limits = {tenantBytes: 1000}, target = path.join(tenantDir, 'a.bin');
  const first = reserve({limits, tenantDir, bytes: 700, paths: [target]});
  const sizeFolder = (...args) => {
    const before = folderBytes(...args);
    writeFileSync(target, Buffer.alloc(700, 1));
    return before;
  };
  try {
    assert.throws(() => reserve({limits, tenantDir, bytes: 700, sizeFolder}), {code: 'QUOTA_EXCEEDED'});
  } finally { first.release(); }
});

test('a reservation counts until released, and not once its process has gone or its id was reused', async () => {
  const tenantDir = temp(), limits = {tenantBytes: 1000};
  const first = reserve({limits, tenantDir, bytes: 700});
  assert.throws(() => reserve({limits, tenantDir, bytes: 700}), {code: 'QUOTA_EXCEEDED'});
  first.release();
  reserve({limits, tenantDir, bytes: 700}).release();

  const record = {place: PLACE, project: null, bytes: 900, paths: [], base: 0};
  put(tenantDir, '.quota/r-00000000000000aa.json');
  writeFileSync(path.join(tenantDir, '.quota/r-00000000000000aa.json'), JSON.stringify({...record, pid: await deadPid()}));
  reserve({limits, tenantDir, bytes: 700}).release();

  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
  try {
    writeFileSync(path.join(tenantDir, '.quota/r-00000000000000bb.json'), JSON.stringify({...record, pid: other.pid}));
    const later = {now: Date.now() + 60_000};
    assert.equal(reservations(tenantDir, later).length, 1);
    // The same id, but a process that started after the record was written.
    assert.equal(reservations(tenantDir, {...later, started: () => Date.now() + 10_000}).length, 0);
    assert.ok(Math.abs(startedAt(other.pid) - Date.now()) < 60_000, 'this system answers when a process started');
    assert.equal(ownedBy(other.pid, Date.now() - 3_600_000), false);
    assert.equal(ownedBy(other.pid, Date.now()), true);
    assert.equal(ownedBy(1, Date.now() - 1000, {place: '00000000'}), true);
  } finally {
    other.kill();
  }
});

test('a write is stopped when it outgrows the quota, and a changing source is refused', async () => {
  const target = path.join(temp(), 'copy');
  assert.throws(() => copyExactly(source(100), target, 50), {code: 'BAD_SOURCE'});
  assert.equal(existsSync(target), false);

  let stopped = false;
  const ffmpeg = async (args, {signal}) => {
    for (let size = 10_000; size <= 2_000_000 && !signal.aborted; size += 10_000) {
      writeFileSync(args.at(-1), Buffer.alloc(size));
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    stopped = signal.aborted;
    if (stopped) throw new Error('killed');
  };
  const roomy = make({deps: {ffmpeg}});
  const id = project(roomy);
  const {asset} = await roomy.importAsset(id, source(100, 1, 'mp4'));
  const dir = path.dirname(roomy.projectDir(id));
  const bounded = createEngine({dir, limits: {projectBytes: folderBytes(roomy.projectDir(id)) + 60_000}, deps: {inspect, ffmpeg}});
  await assert.rejects(bounded.deriveAsset(id, asset.id, {type: 'normalize'}), {code: 'QUOTA_EXCEEDED'});
  assert.equal(stopped, true);
  assert.deepEqual(files(path.join(dir, id, 'cache')), []);
  assert.deepEqual(reservations(dir), []);
});

test('a render that does not fit the quota fails and leaves nothing on it', async () => {
  for (const waits of [true, false]) {
    const engine = make({limits: {projectBytes: 100_000}});
    const id = project(engine), dir = engine.projectDir(id);
    const job = engine.requestRender(id, {start: false});
    assert.deepEqual(job.quota, {projectBytes: 100_000});
    const render = async ({outDir, projectDir, signal}) => {
      put(projectDir, 'cache/segments/landscape/abc.mp4', 60_000);
      put(outDir, 'video-landscape.mp4', 200_000);
      // One kind is still running when the watch looks, the other has already returned.
      if (waits) await new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('stopped'))); });
      return [];
    };
    const done = await runJob(dir, job.id, {render, env: {DRISHYAFORGE_SLOTS_DIR: temp()}});
    assert.deepEqual([done.state, done.problems[0].code], ['failed', 'QUOTA_EXCEEDED']);
    assert.deepEqual([...files(path.join(dir, 'exports')), ...files(path.join(dir, 'cache'))], []);
    assert.deepEqual(reservations(path.dirname(dir)), []);
  }
});

test('an engine that serves remote clients has storage limits unless its maker gave them', () => {
  const dir = temp();
  const quotaOf = (engine) => { engine.requireScanning(); return engine.requestRender(project(engine), {start: false}).quota; };
  assert.deepEqual(quotaOf(createEngine({dir, deps: {startWorker: () => {}}})), {projectBytes: REMOTE_LIMITS.projectBytes, tenantBytes: REMOTE_LIMITS.tenantBytes});
  assert.equal(quotaOf(createEngine({dir, limits: {}, deps: {startWorker: () => {}}})), undefined);
});

test('recovery removes what stopped processes left and nothing else', async () => {
  const engine = make();
  const id = project(engine), dir = engine.projectDir(id), pid = await deadPid();
  await engine.importAsset(id, source(100));
  const job = (state, extra = {}) => {
    const made = engine.requestRender(id, {start: false}).id;
    const file = path.join(dir, 'jobs', `${made}.json`);
    writeFileSync(file, JSON.stringify({...JSON.parse(readFileSync(file, 'utf8')), state, ...extra}));
    put(dir, `exports/${made}/video-landscape.mp4`);
    return made;
  };
  const lost = job('running', {pid}), finished = job('done', {pid}), running = job('running', {pid: process.pid}), waiting = job('queued');
  const gone = [
    `cache/render-${pid}-AbC/public/a.png`, `cache/derive-${pid}-0a1b2c3d4e5f/a.mp4`, `cache/segments/landscape/k.${pid}-0a1b2c.partial.mp4`,
    `cache/tts/x.wav.${pid}.partial`, `sources/0123456789abcdef.${pid}-0a1b2c.partial.png`, `meta.json.${pid}.0a1b2c.tmp`,
    `jobs/${lost}.${pid}-0a1b2c3d.lock`, `import.${pid}-0a1b2c3d.lock`,
  ];
  const kept = [
    `cache/render-${process.pid}-AbC/public/a.png`, `cache/derive-${process.pid}-0a1b2c3d4e5f/a.mp4`, `cache/segments/landscape/k.${process.pid}-0a1b2c.partial.mp4`,
    'cache/segments/landscape/k.mp4', 'cache/tts/x.wav', 'proxies/a.mp4', 'notes.tmp', 'sources/original.partial.png',
  ];
  [...gone, ...kept].forEach((f) => put(dir, f));
  const elsewhere = put(temp(), `victim.${pid}-0a1b2c.partial.mp4`);
  symlinkSync(path.dirname(elsewhere), path.join(dir, 'cache', 'link'), 'junction');
  const before = files(dir).filter((f) => f.startsWith('sources/') && !f.includes(`.${pid}-`));

  const report = engine.recover(id);
  assert.deepEqual(report.failedJobs, [lost]);
  assert.deepEqual(gone.filter((f) => existsSync(path.join(dir, f))), []);
  assert.deepEqual(kept.filter((f) => !existsSync(path.join(dir, f))), []);
  assert.deepEqual(before.filter((f) => !existsSync(path.join(dir, f))), []);
  assert.equal(existsSync(elsewhere), true);
  assert.equal(engine.getJob(id, lost).state, 'failed');
  assert.equal(existsSync(path.join(dir, 'exports', lost)), false);
  for (const other of [finished, running, waiting]) assert.equal(existsSync(path.join(dir, 'exports', other, 'video-landscape.mp4')), true);
  assert.equal(engine.getJob(id, running).state, 'running');
  assert.equal(engine.getJob(id, waiting).state, 'queued');
  assert.deepEqual(engine.recover().removed, []);

  // Asked for, the cache that can be made again goes too; voices and sources stay.
  await run(['recover', id, '--cache'], engine);
  assert.equal(existsSync(path.join(dir, 'cache/segments/landscape/k.mp4')), false);
  assert.equal(existsSync(path.join(dir, 'cache/tts/x.wav')), true);
});

test('a killed derivation is cleared from the quota', async () => {
  const engine = make();
  const id = project(engine), dir = engine.projectDir(id), tenant = path.dirname(dir);
  const {asset} = await engine.importAsset(id, source(100, 1, 'mp4'));
  const worker = fork(child, ['derive', tenant, id, asset.id, '10000000']);
  await new Promise((resolve) => worker.once('message', resolve));
  assert.deepEqual(engine.recover(id).removed, [], 'a running derivation is left alone');
  worker.kill('SIGKILL');
  await new Promise((resolve) => worker.once('exit', resolve));
  assert.equal(files(path.join(dir, 'cache')).length, 1);
  assert.equal(readdirSync(path.join(tenant, '.quota')).filter((f) => f.endsWith('.json')).length, 1);
  engine.recover();
  assert.deepEqual(files(path.join(dir, 'cache')), []);
  assert.deepEqual(files(path.join(tenant, '.quota')), []);
});

/** An engine with two refused files; `verdict.allowed` is what its scanner answers from now on. */
const refusedTwice = async (options = {}) => {
  const verdict = {allowed: false};
  const engine = make({...options, deps: {scan: async () => verdict}});
  const id = project(engine);
  for (const fill of [1, 2]) await assert.rejects(engine.importAsset(id, source(100, fill)), {code: 'FILE_REFUSED'});
  return {engine, id, verdict, entries: await engine.listQuarantine(id)};
};

test('quarantine: inspect, purge one, release only past a fresh scan, never by a crafted id or link', async () => {
  const {engine, id, verdict, entries: [one, two]} = await refusedTwice();
  const dir = engine.projectDir(id);
  const seen = await engine.inspectQuarantine(id, one.id);
  assert.deepEqual([seen.present, seen.bytesOnDisk, seen.code, seen.sha256.length], [true, 100, 'FILE_REFUSED', 64]);
  for (const bad of ['../meta', '..\\..\\x', `${one.id}/../x`, 'audit.log']) {
    await assert.rejects(engine.inspectQuarantine(id, bad), {code: 'NOT_FOUND'});
    await assert.rejects(engine.purgeQuarantine(id, {entry: bad}), {code: 'NOT_FOUND'});
  }
  await assert.rejects(engine.releaseQuarantine(id, one.id, {}), {code: 'BAD_REQUEST'});
  await assert.rejects(engine.releaseQuarantine(id, one.id, {confirm: true}), {code: 'FILE_REFUSED'});
  assert.equal((await engine.listQuarantine(id)).length, 2, 'a failed release neither loses nor duplicates an entry');

  verdict.allowed = true;
  const {asset} = await engine.releaseQuarantine(id, one.id, {confirm: true, rights: {status: 'owned'}});
  assert.deepEqual([asset.rights.status, asset.name], ['owned', 'a.png']);
  assert.deepEqual(await engine.purgeQuarantine(id, {entry: two.id}), {removed: 1});
  assert.deepEqual(await engine.listQuarantine(id), []);
  assert.deepEqual(readFileSync(path.join(dir, 'quarantine/audit.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).action), ['release', 'purge']);

  const remote = createEngine({dir: path.dirname(dir), remote: true, deps: {inspect}});
  await assert.rejects(remote.releaseQuarantine(id, one.id, {confirm: true}), {code: 'NOT_ENTITLED'});

  const outside = temp();
  const precious = put(outside, `${one.id}.held`);
  rmSync(path.join(dir, 'quarantine'), {recursive: true});
  symlinkSync(outside, path.join(dir, 'quarantine'), 'junction');
  await assert.rejects(engine.purgeQuarantine(id), {code: 'NOT_AVAILABLE'});
  await assert.rejects(engine.listQuarantine(id), {code: 'NOT_AVAILABLE'});
  assert.equal(existsSync(precious), true);
});

test('without a scanner nothing is released', async (t) => {
  const saved = process.env.DRISHYAFORGE_CLAMSCAN;
  process.env.DRISHYAFORGE_CLAMSCAN = path.join(temp(), 'none');
  t.after(() => { if (saved === undefined) delete process.env.DRISHYAFORGE_CLAMSCAN; else process.env.DRISHYAFORGE_CLAMSCAN = saved; });
  const {engine, id, entries: [one]} = await refusedTwice();
  const plain = createEngine({dir: path.dirname(engine.projectDir(id)), limits: {}, deps: {inspect}});
  await assert.rejects(plain.releaseQuarantine(id, one.id, {confirm: true}), {code: 'NOT_AVAILABLE'});
  assert.equal((await plain.listQuarantine(id)).length, 2);
});

test('over hosted REST quarantine is for a named administrator of the same tenant, and is logged', async (t) => {
  const a = await refusedTwice(), b = make();
  const logged = [];
  const users = Object.fromEntries([['owner', 'a', 'owner'], ['keeper', 'a', 'admin'], ['other', 'b', 'admin']].map(([userId, tenantId, role]) => [userId, {tenantId, userId, role}]));
  const hosted = {
    authenticate: (req) => users[req.headers['x-test-user']] ?? null, engineFor: (tenant) => (tenant === 'a' ? a.engine : b), secureCookies: true,
    entitlements: {check: async () => ({allowed: true})}, isQuarantineAdmin: (user) => user.userId !== 'owner', audit: (event) => logged.push(event),
  };
  const config = await configure({DF_PORT: '0', DF_MODE: 'hosted', DF_ALLOWED_HOSTS: 'studio.example'}, {hosted});
  const server = createApiServer(config);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const send = (method, url, headers, body) => new Promise((resolve, reject) => {
    const req = request({host: '127.0.0.1', port: server.address().port, method, path: `/api/v1/${url}`, headers: {host: 'studio.example', ...headers}}, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => resolve({status: res.statusCode, headers: res.headers, json: JSON.parse(text)}));
    });
    req.on('error', reject);
    req.end(body);
  });
  const as = async (user) => {
    const session = await send('GET', 'session', {'x-test-user': user});
    const headers = {'x-test-user': user, cookie: session.headers['set-cookie'][0].split(';')[0], 'x-df-csrf': session.json.csrf, origin: 'https://studio.example', 'content-type': 'application/json'};
    return (method, url, body) => send(method, url, headers, body && JSON.stringify(body));
  };
  const owner = await as('owner'), keeper = await as('keeper'), other = await as('other');
  const at = `projects/${a.id}/quarantine`, one = a.entries[0].id;
  assert.equal((await owner('GET', at)).status, 403);
  assert.equal((await owner('GET', `${at}/${one}`)).status, 403);
  assert.equal((await owner('POST', `${at}/purge`, {confirm: true})).status, 403);
  assert.equal((await other('GET', at)).status, 404, 'another tenant has no such project');
  assert.equal((await other('POST', `${at}/purge`, {confirm: true})).status, 404);
  assert.equal((await keeper('GET', at)).json.length, 2);
  assert.equal((await keeper('GET', `${at}/${one}`)).json.present, true);
  assert.equal((await keeper('GET', `${at}/..%2F..%2Fmeta`)).status, 404);
  assert.equal((await keeper('POST', `${at}/purge`, {entry: one, confirm: false})).status, 400);
  assert.deepEqual((await keeper('POST', `${at}/purge`, {entry: one, confirm: true})).json, {removed: 1});
  assert.equal((await keeper('POST', `${at}/release`, {entry: one, confirm: true})).status, 405, 'no hosted release');
  assert.equal(logged.filter((e) => e.outcome === 'denied').length, 3);
  assert.ok(logged.some((e) => e.action === 'quarantine_purge' && e.outcome === 'ok' && e.subject === 'keeper' && e.entry === one && e.tenant === 'a'));
});

/** A place no real owner of this machine has, standing for another container or machine. */
const AWAY = PLACE === 'ffffffff' ? 'eeeeeeee' : 'ffffffff';

test('what another container or machine made is left alone unless a person asks, a day later', async () => {
  const engine = make();
  const id = project(engine), dir = engine.projectDir(id), tenant = path.dirname(dir), pid = await deadPid();
  const job = engine.requestRender(id, {start: false}).id, record = path.join(dir, 'jobs', `${job}.json`);
  writeFileSync(record, JSON.stringify({...JSON.parse(readFileSync(record, 'utf8')), state: 'running', pid, place: AWAY}));
  // The same id as a dead process here, or as this very process: neither says anything about another place.
  const theirs = [
    `cache/render-${pid}_${AWAY}-AbC/public/a.png`, `cache/derive-${process.pid}_${AWAY}-0a1b2c3d4e5f/a.mp4`,
    `cache/segments/landscape/k.${pid}_${AWAY}-0a1b2c.partial.mp4`, `meta.json.${pid}_${AWAY}.0a1b2c.tmp`, `exports/${job}/video-landscape.mp4`,
  ];
  theirs.forEach((f) => put(dir, f));
  put(dir, `import.${pid}_${AWAY}-0a1b2c3d.lock`);
  assert.equal(engine.getJob(id, job).stale, false);
  assert.equal(tryAcquire(dir, 'import'), null, 'their lock holds');

  assert.deepEqual(engine.recover().removed, []);
  clearWorkDirs(path.join(dir, 'cache'));
  assert.deepEqual(theirs.filter((f) => !existsSync(path.join(dir, f))), []);
  assert.deepEqual(engine.recover(undefined, {elsewhere: true}).removed, [], 'asked for, but written just now');

  // Ten minutes of silence ends a lock or reservation, which its holder would have kept fresh; files wait a day.
  const later = (ms) => ({probe: {now: Date.now() + ms}});
  assert.deepEqual(recover(tenant, later(11 * 60_000)).removed.map((r) => r.reason), ['lock of a stopped process']);
  assert.deepEqual(recover(tenant, later(25 * 3600_000)).removed, []);
  assert.deepEqual(theirs.filter((f) => !existsSync(path.join(dir, f))), []);
  const report = recover(tenant, {elsewhere: true, ...later(25 * 3600_000)});
  assert.ok(report.removed.length);
  // Their job's age is read from the real clock, which has not moved, so it and its export stay.
  assert.deepEqual(theirs.filter((f) => existsSync(path.join(dir, f))), [`exports/${job}/video-landscape.mp4`]);
  assert.equal(engine.getJob(id, job).state, 'running');
});

test('a work folder or reservation from elsewhere is not judged by the processes of this machine', async () => {
  const cache = temp(), pid = await deadPid();
  const work = `render-${pid}_${AWAY}-x`;
  put(cache, `${work}/pins.json`);
  writeFileSync(path.join(cache, work, 'pins.json'), '["segments/a.mp4"]');
  clearWorkDirs(cache);
  assert.equal(existsSync(path.join(cache, work)), true);
  assert.equal(pinned(cache).has(path.join(cache, 'segments/a.mp4')), true);

  const tenantDir = temp();
  put(tenantDir, '.quota/r-00000000000000cc.json');
  writeFileSync(path.join(tenantDir, '.quota/r-00000000000000cc.json'), JSON.stringify({pid, place: AWAY, project: null, bytes: 900, paths: [], base: 0}));
  assert.equal(reservations(tenantDir).length, 1);
  assert.equal(reservations(tenantDir, {now: Date.now() + 11 * 60_000}).length, 0);
});

test('this process keeps what it wrote however long ago, as after the machine slept', () => {
  assert.equal(ownedBy(process.pid, Date.now()), true);
  assert.ok(startedAt(process.pid) === startedAt(process.pid), 'its start does not move');
});

test('recovery clears abandoned fetched files and temporary folders, and a damaged project stops nothing', async () => {
  const engine = make();
  const good = project(engine), bad = project(engine), tenant = path.dirname(engine.projectDir(good)), pid = await deadPid();
  put(engine.projectDir(bad), 'jobs/broken.json');
  const lost = put(engine.projectDir(good), `meta.json.${pid}_${PLACE}.0a1b2c.tmp`);
  const fetched = put(tenant, '.providers/staging/ai-image-0123456789abcdef.png');
  const voice = put(tenant, '.providers/voice/ai-voice-0123456789abcdef.wav');
  const dead = mkdtempSync(tempPrefix('upload').replace(TAG, `${pid}_${PLACE}`));
  const live = mkdtempSync(tempPrefix('upload'));
  temps.push(dead, live);
  let report = engine.recover();
  assert.deepEqual([existsSync(dead), existsSync(live), existsSync(lost), existsSync(fetched)], [false, true, false, true]);
  assert.deepEqual(report.skipped.map((s) => s.path), [bad]);
  report = recover(tenant, {probe: {now: Date.now() + 25 * 3600_000}});
  assert.deepEqual([existsSync(fetched), existsSync(voice)], [false, true]);
});

test('a full quota refuses before anything is fetched or paid for, and emptying quarantine removes damaged entries', async () => {
  const {engine, id} = await refusedTwice();
  const dir = engine.projectDir(id);
  put(dir, 'quarantine/20260101000000000-000001-0a1b2c.json', 3);
  put(dir, 'quarantine/20260101000000000-000001-0a1b2c.held');
  await engine.purgeQuarantine(id);
  assert.deepEqual(readdirSync(path.join(dir, 'quarantine')), ['audit.log']);
  const full = createEngine({dir: path.dirname(dir), limits: {projectBytes: 1}, deps: {inspect}});
  assert.throws(() => full.checkRoom(id), {code: 'QUOTA_EXCEEDED'});
  engine.checkRoom(id);
});

test('a paid result is only asked for when the largest answer has room, and then is not lost to the import', async () => {
  const MB = 1024 ** 2, dir = temp();
  const env = {DRISHYAFORGE_MEDIA_CONSENT: 'send-media-requests', ELEVENLABS_API_KEY: 'mock', DRISHYAFORGE_ELEVENLABS_MUSIC_USD_PER_MINUTE: '0.2'};
  const audio = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(100_000, 1)]);
  let calls = 0;
  const fetch = async () => { calls++; return new Response(audio, {headers: {'content-type': 'audio/mpeg'}}); };
  const hearing = async () => ({kind: 'audio', duration: 1, hasAudio: true});
  const run = async (tenantBytes) => {
    const engine = createEngine({dir, limits: {tenantBytes}, deps: {inspect: hearing}});
    const id = project(engine);
    const service = createMediaService({env, dir: path.join(dir, '.providers'), fetch});
    return projectMedia(service, engine, id).generate({kind: 'music', prompt: 'x', seconds: 10}, {consent: true, maxUsd: 1});
  };
  await assert.rejects(run(60 * MB), {code: 'QUOTA_EXCEEDED'});
  assert.equal(calls, 0, 'refused before anything was sent or charged');
  // Room for the bound and hardly more: the hold does not count against the import of what arrived.
  const made = await run(folderBytes(dir) + 64 * MB + 20_000);
  assert.deepEqual([calls, made.asset.bytes], [1, audio.length]);
  assert.deepEqual(files(path.join(dir, '.providers', 'staging')), []);
  assert.deepEqual(reservations(dir), []);
});

test('voice takes are evicted least recently used first, never leaving a note without its sound', () => {
  const dir = temp(), voice = path.join(dir, 'voice');
  for (const [i, name] of ['old', 'used', 'new'].entries()) {
    put(voice, `ai-voice-${name}.wav`, 100);
    writeFileSync(path.join(voice, `${name}.json`), JSON.stringify({file: `ai-voice-${name}.wav`}));
    const at = new Date(Date.now() - (3 - i) * 60_000);
    for (const file of [`ai-voice-${name}.wav`, `${name}.json`]) utimesSync(path.join(voice, file), at, at);
  }
  utimesSync(path.join(voice, 'used.json'), new Date(), new Date());
  pruneVoice(voice, 200);
  assert.deepEqual(readdirSync(voice).sort(), ['ai-voice-new.wav', 'ai-voice-used.wav', 'new.json', 'used.json']);
  const engine = createEngine({dir: temp(), limits: {}, deps: {inspect}});
  const tenant = path.dirname(engine.projectDir(project(engine)));
  put(tenant, '.providers/voice/a.wav');
  engine.recover(undefined, {cache: true});
  assert.deepEqual(files(path.join(tenant, '.providers')), []);
});

test('an upload takes quota room before it fills the temporary disk', async () => {
  const body = (bytes, declared) => Object.assign(Readable.from([Buffer.alloc(bytes)]), {headers: declared ? {'content-length': String(bytes)} : {}});
  const engine = make({limits: {tenantBytes: 10 * 1024 ** 2}});
  const id = project(engine), tenant = path.dirname(engine.projectDir(id));
  const hold = (bytes) => engine.holdRoom(id, {bytes});
  for (const declared of [true, false]) {
    await assert.rejects(streamToFile(body(11 * 1024 ** 2, declared), path.join(temp(), 'a'), 2 ** 30, {hold}), {code: 'QUOTA_EXCEEDED'});
  }
  assert.equal(await streamToFile(body(1000, true), path.join(temp(), 'a'), 2 ** 30, {hold}), 1000);
  assert.deepEqual(reservations(tenant), []);
});

test('the spending and routing locks are not taken from a live holder, and are from a dead one', async () => {
  const dir = temp(), state = path.join(dir, 'state.json');
  const spend = () => reserveModel(fileState(state), {usd: 1, limits: {perDayUsd: 5}});
  put(dir, `state.json.${await deadPid()}_${PLACE}-0a1b2c3d.lock`);
  put(dir, `ledger.${await deadPid()}_${PLACE}-0a1b2c3d.lock`);
  spend();
  openLedger(dir).reserve({provider: 'p', kind: 'voice', usd: 1}, {maxRequestUsd: 5, budgetUsd: 5});
  const release = tryAcquire(dir, 'state.json');
  const old = new Date(Date.now() - 3600_000);
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.lock'))) utimesSync(path.join(dir, name), old, old);
  assert.throws(spend, {code: 'BRAIN_STATE'});
  release();
  spend();
});

test('starting up clears temporary folders of stopped processes, unless recovery is off', async () => {
  const dead = mkdtempSync(tempPrefix('upload').replace(TAG, `${await deadPid()}_${PLACE}`));
  temps.push(dead);
  sweepAtStart({DRISHYAFORGE_AUTO_RECOVERY: 'off'});
  assert.equal(existsSync(dead), true);
  sweepAtStart({});
  assert.equal(existsSync(dead), false);
});
