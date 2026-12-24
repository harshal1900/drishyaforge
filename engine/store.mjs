// Projects on disk: immutable sources, one file per revision, and approvals bound to a revision's content hash.
//   <dir>/<projectId>/meta.json, revisions/000001.json, approvals.json, sources/, jobs/, exports/
import {createHash, randomBytes} from 'node:crypto';
import {chmodSync, copyFileSync, createReadStream, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {checkAtlas, checkFont} from './assets/data.mjs';
import {quarantine, QUARANTINE_CODES, QUARANTINE_LIMITS} from './assets/quarantine.mjs';
import {screeningFromEnv} from './assets/screen.mjs';
import {sanitizeSvg, SVG_LIMITS} from './assets/svg.mjs';
import {approvalBinding, approvalMatches} from './contracts.mjs';
import {outputSettings} from './output.mjs';
import {assertValid, emptyDocument, EngineError, FORMATS, ID, SCHEMA_VERSION} from './schema.mjs';
import {applyOps, diffDocuments} from './ops.mjs';
import {TAG} from './owner.mjs';
import {copyExactly} from './quota.mjs';
import {acquireSync} from './render/lock.mjs';
import {normalizeRights, tightenRights} from './assets/rights.mjs';

const now = () => new Date().toISOString();
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
export const writeJson = (file, value) => {
  mkdirSync(path.dirname(file), {recursive: true});
  const temporary = `${file}.${TAG}.${randomBytes(3).toString('hex')}.tmp`;
  writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n');
  replaceFile(temporary, file);
};

/** Windows refuses to replace a file another process has open just then, so the rename waits for the reader. */
const replaceFile = (from, to) => {
  const until = Date.now() + 5000;
  for (let wait = 1; ; wait = Math.min(wait * 2, 50)) {
    try { return renameSync(from, to); } catch (error) {
      if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || Date.now() > until) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    }
  }
};

/** Keys sorted, so the same content always has the same hash. */
const stable = (value) => (Array.isArray(value) ? value.map(stable)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, stable(value[k])])) : value);
export const contentHash = (doc) => `sha256:${createHash('sha256').update(JSON.stringify(stable(doc))).digest('hex')}`;

export const hashFile = async (file) => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
};

const slug = (name) => String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'project';
const revisionFile = (n) => `${String(n).padStart(6, '0')}.json`;

/**
 * The installation's own malware or moderation check, or the ClamAV one in assets/screen.mjs when switched on. It answers {allowed, reason?};
 * anything but a clear yes, including a failure of the checker, refuses the file.
 */
const screen = async (scan, file, about) => {
  let verdict;
  try { verdict = await scan(file, about); } catch (error) {
    console.error(`file check failed: ${error.message}`);
    throw new EngineError('SCAN_FAILED', 'the file could not be checked, so it was not accepted');
  }
  if (verdict?.allowed !== true) throw new EngineError('FILE_REFUSED', String(verdict?.reason ?? 'the file was refused').slice(0, 300));
};

/**
 * Checks for files that are data for a renderer. A font is parsed and its embedding flag recorded; a .json file
 * shaped like a sprite atlas must be a valid one for an image already imported into the project.
 */
const checkData = (file, facts, doc) => {
  if (facts.kind === 'font') return {...facts, embedding: checkFont(readFileSync(file)).embedding};
  if (facts.kind !== 'document' || path.extname(file) !== '.json') return facts;
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8')); } catch { return facts; }
  if (!data?.frames || !data.image) return facts;
  const image = doc.assets.find((a) => a.kind === 'image' && a.name === data.image);
  if (!image?.width) throw new EngineError('BAD_MEDIA', `import the atlas image "${String(data.image).slice(0, 80)}" before its atlas`);
  checkAtlas(data, image);
  return {...facts, atlasImage: image.id};
};

export const openStore = (dir) => {
  const base = path.resolve(dir);
  const folder = (id) => {
    if (!ID.test(id ?? '')) throw new EngineError('NOT_FOUND', 'no such project');
    return path.join(base, id);
  };
  const meta = (id) => {
    const file = path.join(folder(id), 'meta.json');
    if (!existsSync(file)) throw new EngineError('NOT_FOUND', `no project "${id}"`);
    const value = readJson(file);
    if (value.schemaVersion > SCHEMA_VERSION) throw new EngineError('NEWER_SCHEMA', `project "${id}" needs a newer engine`);
    return value;
  };
  const saveMeta = (value) => writeJson(path.join(folder(value.id), 'meta.json'), {...value, updatedAt: now()});
  const revision = (id, n) => {
    const head = meta(id).head;
    const wanted = n ?? head;
    const file = path.join(folder(id), 'revisions', revisionFile(wanted));
    if (!Number.isInteger(wanted) || !existsSync(file)) throw new EngineError('NOT_FOUND', `no revision ${wanted}`);
    return readJson(file);
  };

  /** Writes the next revision. `wx` makes two writers from the same base collide instead of overwriting. */
  const commit = (id, doc, {baseRevision, author = 'human', summary = ''}) => {
    const current = meta(id);
    if (baseRevision !== current.head) throw new EngineError('REVISION_CONFLICT', `the project is at revision ${current.head}; read it again before changing it`);
    const n = current.head + 1;
    const record = {revision: n, parent: current.head || null, createdAt: now(), author, summary: String(summary).slice(0, 500), hash: contentHash(assertValid(doc)), doc};
    const file = path.join(folder(id), 'revisions', revisionFile(n));
    mkdirSync(path.dirname(file), {recursive: true});
    try { writeFileSync(file, JSON.stringify(record, null, 2) + '\n', {flag: 'wx'}); } catch (error) {
      if (error.code === 'EEXIST') throw new EngineError('REVISION_CONFLICT', 'another change was saved first; read the project again');
      throw error;
    }
    saveMeta({...current, head: n});
    return record;
  };

  const approvalsFile = (id) => path.join(folder(id), 'approvals.json');
  const approvals = (id) => (existsSync(approvalsFile(id)) ? readJson(approvalsFile(id)) : []);

  const store = {
    dir: base,
    projectDir: (id) => { meta(id); return folder(id); },
    create({name = 'Untitled', brief} = {}) {
      const doc = assertValid(emptyDocument(brief)); // before any folder exists, so a bad brief leaves nothing behind
      const id = `${slug(name)}-${randomBytes(3).toString('hex')}`;
      mkdirSync(folder(id), {recursive: true});
      saveMeta({schemaVersion: SCHEMA_VERSION, id, name: String(name).slice(0, 120), createdAt: now(), archived: false, head: 0});
      commit(id, doc, {baseRevision: 0, summary: 'Created'});
      return store.get(id);
    },
    list({includeArchived = false} = {}) {
      if (!existsSync(base)) return [];
      return readdirSync(base).flatMap((id) => {
        try { return [meta(id)]; } catch { return []; }
      }).filter((m) => includeArchived || !m.archived).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    get(id, n) {
      const record = revision(id, n);
      return {...meta(id), revision: record.revision, hash: record.hash, summary: record.summary, author: record.author, doc: record.doc, approvals: approvals(id).filter((a) => a.hash === record.hash)};
    },
    rename: (id, name) => saveMeta({...meta(id), name: String(name).slice(0, 120)}),
    archive: (id, archived = true) => saveMeta({...meta(id), archived: !!archived}),
    duplicate(id, name) {
      const source = revision(id);
      const copy = store.create({name: name ?? `${meta(id).name} copy`});
      const from = path.join(folder(id), 'sources');
      try {
        if (existsSync(from)) {
          const to = path.join(folder(copy.id), 'sources');
          mkdirSync(to, {recursive: true});
          // Copied under a partial name, so a killed copy leaves nothing that passes for a source.
          for (const file of readdirSync(from).filter((f) => !f.includes('.partial'))) {
            const partial = path.join(to, `${file}.${TAG}-${randomBytes(3).toString('hex')}.partial${path.extname(file)}`);
            copyFileSync(path.join(from, file), partial);
            renameSync(partial, path.join(to, file));
          }
        }
      } catch (error) {
        rmSync(folder(copy.id), {recursive: true, force: true});
        throw error;
      }
      commit(copy.id, source.doc, {baseRevision: 1, summary: `Duplicated from ${id}`});
      return store.get(copy.id);
    },
    revisions(id) {
      return Array.from({length: meta(id).head}, (_, i) => {
        const {doc, ...record} = revision(id, i + 1);
        return record;
      });
    },
    propose(id, ops) {
      const current = revision(id);
      const next = applyOps(current.doc, ops);
      return {baseRevision: current.revision, hash: contentHash(next), changes: diffDocuments(current.doc, next), doc: next};
    },
    apply(id, ops, options = {}) {
      const current = revision(id);
      commit(id, applyOps(current.doc, ops), {baseRevision: current.revision, ...options});
      return store.get(id);
    },
    /**
     * A person's correction of what is recorded about an asset's rights. Deliberately not an operation, so no planner
     * or agent can send it. What a provider recorded (terms, limitations, source) is kept; history keeps the old record.
     */
    setAssetRights(id, assetId, {status, license, source, author, consent, expiresAt, voiceType} = {}, {baseRevision} = {}) {
      if (!['owned', 'licensed', 'public-domain', 'unverified'].includes(status)) throw new EngineError('BAD_REQUEST', 'say whether this is owned, licensed, public-domain or unverified');
      const doc = structuredClone(revision(id).doc);
      const asset = doc.assets.find((a) => a.id === assetId);
      if (!asset) throw new EngineError('NOT_FOUND', 'no such asset');
      const {evidence, ...kept} = asset.rights ?? {};
      const given = Object.fromEntries(Object.entries({license, source, creator: author, consent, expiresAt, voiceType}).filter(([, v]) => v !== undefined && v !== ''));
      if (source) given.sourcePage = source;
      asset.rights = normalizeRights({...kept, ...given, status, declaredBy: 'person',
        evidence: {note: 'changed by a person in the project', checkedAt: now(), method: status === 'owned' ? 'declared' : 'reported'}});
      commit(id, doc, {baseRevision, summary: `Changed the rights of ${asset.name ?? asset.id}`});
      return store.get(id);
    },
    /** A restore is a new revision, so history is never rewritten. */
    restore(id, n, options = {}) {
      commit(id, revision(id, n).doc, {baseRevision: meta(id).head, summary: `Restored revision ${n}`, ...options});
      return store.get(id);
    },
    /**
     * Approval belongs to a person, to one exact content hash and to the outputs they accepted; any edit leaves it
     * behind. `formats` are the shapes approved for the final render, by default those the project asks for.
     */
    approve(id, {revision: n, kind, by, formats}) {
      const record = revision(id, n);
      if (!['preview', 'final', 'publish'].includes(kind)) throw new EngineError('BAD_REQUEST', 'kind must be preview, final or publish');
      if (record.revision !== meta(id).head) throw new EngineError('STALE_APPROVAL', 'only the current revision can be approved');
      if (typeof by !== 'string' || !by.trim()) throw new EngineError('BAD_REQUEST', 'say who approves');
      const chosen = [...new Set(formats ?? record.doc.brief.formats)].sort();
      if (!chosen.length || !chosen.every((f) => FORMATS.includes(f))) throw new EngineError('BAD_REQUEST', `choose formats from: ${FORMATS.join(', ')}`);
      // One binding per shape, each with the size and frame rate the final file will have.
      const outputs = chosen.map((f) => ({...approvalBinding({revision: record.revision, quality: 'final', formats: [f], hash: record.hash}), output: outputSettings(record.doc, f, 'final')}));
      const entry = {kind, revision: record.revision, hash: record.hash, by: by.slice(0, 80), at: now(), outputs};
      writeJson(approvalsFile(id), [...approvals(id), entry]);
      return entry;
    },
    isApproved: (id, kind, n) => {
      const record = revision(id, n);
      return approvals(id).some((a) => a.kind === kind && a.hash === record.hash);
    },
    /**
     * Refuses a final render unless a person approved the preview of this revision for every requested shape at the
     * settings it would be made with. An approval recorded without those settings covers nothing.
     */
    assertFinalApproved(id, {revision: n, formats}) {
      const record = revision(id, n);
      const given = approvals(id).filter((a) => a.kind === 'preview' && a.hash === record.hash);
      const bound = given.flatMap((a) => a.outputs ?? []);
      const uncovered = formats.filter((f) => {
        const expected = approvalBinding({revision: record.revision, quality: 'final', formats: [f], hash: record.hash});
        const output = JSON.stringify(outputSettings(record.doc, f, 'final'));
        return !bound.some((b) => approvalMatches(b, expected) && JSON.stringify(b.output) === output);
      });
      if (!given.length) throw new EngineError('APPROVAL_REQUIRED', 'a person must approve the preview of this revision first');
      if (uncovered.length) {
        throw new EngineError('APPROVAL_REQUIRED', bound.some((b) => b.revision === record.revision)
          ? `the approval does not cover ${uncovered.join(', ')} at these output settings; render a preview of that shape and approve it`
          : 'the approval does not record the outputs of this revision; a person must approve its preview again');
      }
    },
    /**
     * Copies a file into the project as an immutable source. The original is only read.
     * `inspect` returns media facts and rejects broken or unsupported files (engine/media).
     * `admit(bytes, paths)` holds room for the copy and answers the function that lets it go.
     * `keepRefused: false` does not quarantine a refused file (it is one that is already there).
     */
    async importAsset(id, file, {rights, inspect, scan, origin = 'supplied', maxBytes = 4 * 1024 ** 3, requireScanner = false, admit, keepRefused = true, name = path.basename(path.resolve(file))} = {}) {
      const source = path.resolve(file);
      const stat = existsSync(source) ? lstatSync(source) : null;
      if (!stat?.isFile()) throw new EngineError('BAD_SOURCE', 'the source must be a regular file (not a link or folder)');
      if (!stat.size || stat.size > maxBytes) throw new EngineError('BAD_SOURCE', `the source must be between 1 byte and ${maxBytes} bytes`);
      const extension = path.extname(source).toLowerCase();
      if (!/^\.[a-z0-9]{1,5}$/.test(extension)) throw new EngineError('BAD_SOURCE', 'the source needs a simple file extension');
      // An SVG is stored only as the cleaner rewrites it; its hash and size are those of the stored file.
      if (extension === '.svg' && stat.size > SVG_LIMITS.bytes) throw new EngineError('BAD_SOURCE', 'the SVG file is too large');
      /** A refused file is kept for a person, within the quota: with no room only the refusal is recorded. */
      const refused = (from, error, copy) => {
        if (!keepRefused || !QUARANTINE_CODES.includes(error.code)) return;
        let release, record = false;
        try { if (copy) release = admit?.(stat.size, []); } catch (full) { if (!['QUOTA_EXCEEDED', 'DISK_FULL'].includes(full.code)) throw full; record = true; }
        try { quarantine(folder(id), from, {name, error, origin, copy}, record ? {...QUARANTINE_LIMITS, bytes: 0} : undefined); } finally { release?.(); }
      };
      let cleaned = null;
      try {
        if (extension === '.svg') cleaned = sanitizeSvg(readFileSync(source)).data;
      } catch (error) {
        meta(id);
        refused(source, error, true);
        throw error;
      }
      const digest = cleaned ? createHash('sha256').update(cleaned).digest('hex') : await hashFile(source);
      /** The answer when the project already has these bytes, or null. */
      const reuse = () => {
        const current = revision(id);
        const known = current.doc.assets.find((a) => a.sha256 === digest);
        if (!known) return null;
        // The same bytes declared again with stricter terms must not inherit the looser record. Nothing is relaxed.
        const tightened = tightenRights(known.rights, rights === undefined ? undefined : normalizeRights(rights));
        if (!tightened) return {asset: known, project: store.get(id), reused: true};
        const doc = structuredClone(current.doc);
        const asset = doc.assets.find((a) => a.id === known.id);
        asset.rights = tightened;
        commit(id, doc, {baseRevision: current.revision, summary: `Recorded stricter rights of ${asset.name ?? asset.id}`});
        return {asset, project: store.get(id), reused: true};
      };
      const already = reuse();
      if (already) return already;
      const size = cleaned?.length ?? stat.size;
      const relative = `sources/${digest.slice(0, 16)}${extension}`;
      const target = path.join(folder(id), relative);
      // Checked under a partial name: a killed import leaves nothing that passes for a source.
      const partial = path.join(folder(id), 'sources', `${digest.slice(0, 16)}.${TAG}-${randomBytes(3).toString('hex')}.partial${extension}`);
      const release = admit?.(size, [partial, target]);
      try {
        mkdirSync(path.dirname(target), {recursive: true});
        if (cleaned) writeFileSync(partial, cleaned, {flag: 'wx'});
        else copyExactly(source, partial, size);
        const doc = revision(id).doc;
        let facts;
        try {
          facts = checkData(partial, await inspect(partial), doc);
          // A caller's own check replaces the configured one.
          const check = scan ?? screeningFromEnv(process.env, {remote: requireScanner}).scan;
          if (check) await screen(check, partial, {projectId: id, name, kind: facts.kind, origin});
        } catch (error) {
          refused(partial, error, false);
          throw error;
        }
        // One import of a project is saved at a time, so two of the same bytes cannot remove each other's file.
        const unlock = acquireSync(folder(id), 'import');
        try {
          const meanwhile = reuse();
          if (meanwhile) return meanwhile;
          // A file of another size is what an import killed before it was saved left behind.
          const created = lstatSync(target, {throwIfNoEntry: false})?.size !== size;
          if (created) {
            rmSync(target, {force: true});
            renameSync(partial, target);
            chmodSync(target, 0o444);
          }
          const asset = {
            id: `a-${digest.slice(0, 12)}`, ...facts, file: relative, sha256: digest, bytes: size, origin,
            name: name.slice(0, 120), importedAt: now(), rights: normalizeRights(rights),
          };
          const current = revision(id);
          try {
            commit(id, applyOps(current.doc, [{op: 'addAsset', asset}]), {baseRevision: current.revision, summary: `Imported ${asset.name}`});
          } catch (error) {
            if (created) rmSync(target, {force: true});
            throw error;
          }
          return {asset, project: store.get(id), reused: false};
        } finally {
          unlock();
        }
      } finally {
        rmSync(partial, {force: true});
        release?.();
      }
    },
  };
  return store;
};
