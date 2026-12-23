// The local catalog: items already obtained, with their rights, searched before anything new is looked for.
// One JSON file in a folder the caller chooses; duplicates are recognised by content hash or provider item id,
// their tags are merged, and the rights recorded first are kept. Each tenant has a separate file, so one can never
// read another's items. Items may expire, and a person can delete them.
import {existsSync, readFileSync, rmSync} from 'node:fs';
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {writeJson} from '../store.mjs';
import {checkRights} from './rights.mjs';
import {needsConsent} from './voice.mjs';

const tagList = (tags) => [...new Set((tags ?? []).map((t) => String(t).trim().toLowerCase().slice(0, 60)).filter(Boolean))].slice(0, 50);

export const openCatalog = (dir, {tenant, now = () => Date.now()} = {}) => {
  // Lower case only: on a case-insensitive disk "A" and "a" would share a folder.
  if (tenant !== undefined && !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(tenant)) throw new EngineError('BAD_REQUEST', 'a tenant id is lower-case letters, digits, - and _');
  const base = tenant === undefined ? path.resolve(dir) : path.join(path.resolve(dir), 'tenants', tenant);
  const file = path.join(base, 'catalog.json');
  const read = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).items : []);
  const expired = (x) => x.expiresAt !== undefined && !(Date.parse(x.expiresAt) > now());
  const all = () => read().filter((x) => !expired(x));
  const matches = (x, key) => !!key && (x.sha256 === key || x.rights.itemId === key);
  /** Drops items and the files the catalog holds for them; a file outside its folder is never touched. */
  const drop = (items, gone) => {
    const kept = items.filter((x) => !gone.includes(x));
    save(kept);
    for (const item of gone) {
      if (!item.file) continue;
      const target = path.resolve(base, item.file);
      const inside = target.startsWith(base + path.sep) && target !== file && !path.relative(base, target).startsWith(`tenants${path.sep}`);
      if (inside && !kept.some((x) => x.file && path.resolve(base, x.file) === target)) rmSync(target, {force: true});
    }
    return gone.length;
  };
  const save = (items) => writeJson(file, {schemaVersion: 1, items});
  const same = (a, b) => (!!a.sha256 && a.sha256 === b.sha256) || (!!a.rights?.itemId && a.rights.provider === b.rights?.provider && a.rights.itemId === b.rights.itemId);
  return {
    all,
    /** {kind, title, tags?, file?, sha256?, rights}. Returns {item, reused}. */
    add(item) {
      if (!item?.kind || !item.rights || !(item.sha256 || item.rights.itemId)) throw new EngineError('BAD_REQUEST', 'an item needs kind, rights and a sha256 or provider item id');
      if (item.expiresAt !== undefined && !(Date.parse(item.expiresAt) > 0)) throw new EngineError('BAD_REQUEST', 'expiresAt must be a date');
      const items = read();
      const known = items.find((x) => same(x, item));
      if (known) {
        const tags = tagList([...(known.tags ?? []), ...(item.tags ?? [])]);
        // A later copy may add what the first lacked: tags, the content hash once it was downloaded, a file, or rights
        // where none were recorded.
        const better = known.rights?.status === 'unverified' && item.rights.status !== 'unverified';
        let rights = better ? item.rights : known.rights;
        // A later copy that says this is a person's or cloned voice is never dropped: it brings the need for consent.
        if (needsConsent(item.rights) && !needsConsent(rights)) {
          const {voiceType, provider, voice} = item.rights;
          rights = {...rights, voiceType, ...(provider && voice ? {provider, voice} : {})};
        }
        const merged = {...known, rights, ...(better && item.expiresAt ? {expiresAt: item.expiresAt} : {}), ...(known.file || !item.file ? {} : {file: item.file}), ...(tags.length ? {tags} : {}), ...(known.sha256 || !item.sha256 ? {} : {sha256: item.sha256})};
        if (JSON.stringify(merged) !== JSON.stringify(known)) save(items.map((x) => (x === known ? merged : x)));
        return {item: merged, reused: true};
      }
      const made = {...structuredClone(item), ...(item.tags ? {tags: tagList(item.tags)} : {})};
      save([...items, made]);
      return {item: made, reused: false};
    },
    /** The kept file of an unexpired item, or null. Only a path inside this catalogue's folder is given out. */
    fileOf(key) {
      const found = all().find((x) => matches(x, key));
      if (!found) throw new EngineError('NOT_FOUND', 'no such catalog item (it may have expired)');
      const target = found.file ? path.resolve(base, found.file) : null;
      return {item: found, file: target?.startsWith(base + path.sep) && existsSync(target) ? target : null};
    },
    /** Replaces the rights of the item with this content hash, after a person corrected them. */
    setRights(sha256, rights) {
      const items = read();
      const found = items.find((x) => x.sha256 === sha256);
      if (!found) return false;
      found.rights = structuredClone(rights);
      if (Date.parse(rights.expiresAt) > 0) found.expiresAt = rights.expiresAt; else delete found.expiresAt;
      save(items);
      return true;
    },
    /** Changes the tags of the item with this content hash or provider item id. */
    tag(key, {add = [], remove = []} = {}) {
      const items = read();
      const found = items.find((x) => !expired(x) && matches(x, key));
      if (!found) throw new EngineError('NOT_FOUND', 'no such catalog item');
      const gone = new Set(tagList(remove));
      found.tags = tagList([...(found.tags ?? []), ...add]).filter((t) => !gone.has(t));
      save(items);
      return found;
    },
    /** A person's deletion of the item with this content hash or provider item id. */
    remove(key) {
      const items = read();
      const gone = items.filter((x) => matches(x, key));
      if (!gone.length) throw new EngineError('NOT_FOUND', 'no such catalog item');
      return drop(items, gone);
    },
    /** Deletes expired items; returns how many. */
    purgeExpired() {
      const items = read();
      return drop(items, items.filter(expired));
    },
    /** Items matching every word; with `intent`, only those whose rights allow it. */
    search(query = '', {kind, intent, tags, limit = 20} = {}) {
      const needed = tagList(tags);
      const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
      return all().filter((x) => !kind || x.kind === kind)
        .filter((x) => needed.every((t) => tagList(x.tags).includes(t)))
        .filter((x) => { const hay = [x.title, ...(x.tags ?? []), x.rights.creator].join(' ').toLowerCase(); return words.every((w) => hay.includes(w)); })
        .filter((x) => !intent || checkRights(x.rights, intent).ok)
        .map((x) => ({x, rank: words.reduce((n, w) => n + (String(x.title ?? '').toLowerCase().includes(w) ? 2 : 0) + (tagList(x.tags).includes(w) ? 1 : 0), 0)}))
        .sort((a, b) => b.rank - a.rank).map((r) => r.x).slice(0, limit);
    },
  };
};
