// The local catalog: items already obtained, with their rights, searched before anything new is looked for.
// One JSON file in a folder the caller chooses; duplicates are recognised by content hash or provider item id,
// their tags are merged, and the rights recorded first are kept.
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {writeJson} from '../store.mjs';
import {checkRights} from './rights.mjs';

const tagList = (tags) => [...new Set((tags ?? []).map((t) => String(t).trim().toLowerCase().slice(0, 60)).filter(Boolean))].slice(0, 50);

export const openCatalog = (dir) => {
  const file = path.join(path.resolve(dir), 'catalog.json');
  const all = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).items : []);
  const save = (items) => writeJson(file, {schemaVersion: 1, items});
  const same = (a, b) => (!!a.sha256 && a.sha256 === b.sha256) || (!!a.rights?.itemId && a.rights.provider === b.rights?.provider && a.rights.itemId === b.rights.itemId);
  return {
    all,
    /** {kind, title, tags?, file?, sha256?, rights}. Returns {item, reused}. */
    add(item) {
      if (!item?.kind || !item.rights || !(item.sha256 || item.rights.itemId)) throw new EngineError('BAD_REQUEST', 'an item needs kind, rights and a sha256 or provider item id');
      const items = all();
      const known = items.find((x) => same(x, item));
      if (known) {
        const tags = tagList([...(known.tags ?? []), ...(item.tags ?? [])]);
        // A later copy may add what the first lacked: tags, or the content hash once it was downloaded.
        const merged = {...known, ...(tags.length ? {tags} : {}), ...(known.sha256 || !item.sha256 ? {} : {sha256: item.sha256})};
        if (JSON.stringify(merged) !== JSON.stringify(known)) save(items.map((x) => (x === known ? merged : x)));
        return {item: merged, reused: true};
      }
      const made = {...structuredClone(item), ...(item.tags ? {tags: tagList(item.tags)} : {})};
      save([...items, made]);
      return {item: made, reused: false};
    },
    /** Changes the tags of the item with this content hash or provider item id. */
    tag(key, {add = [], remove = []} = {}) {
      const items = all();
      const found = items.find((x) => !!key && (x.sha256 === key || x.rights.itemId === key));
      if (!found) throw new EngineError('NOT_FOUND', 'no such catalog item');
      const gone = new Set(tagList(remove));
      found.tags = tagList([...(found.tags ?? []), ...add]).filter((t) => !gone.has(t));
      save(items);
      return found;
    },
    /** Items matching every word; with `intent`, only those whose rights allow it. */
    search(query = '', {kind, intent, tags, limit = 20} = {}) {
      const needed = tagList(tags);
      const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
      return all().filter((x) => !kind || x.kind === kind)
        .filter((x) => needed.every((t) => tagList(x.tags).includes(t)))
        .filter((x) => { const hay = [x.title, ...(x.tags ?? []), x.rights.creator].join(' ').toLowerCase(); return words.every((w) => hay.includes(w)); })
        .filter((x) => !intent || checkRights(x.rights, intent).ok).slice(0, limit);
    },
  };
};
