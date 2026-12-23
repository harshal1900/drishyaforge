// The local catalog: items already obtained, with their rights, searched before anything new is looked for.
// One JSON file in a folder the caller chooses; duplicates are recognised by content hash or provider item id.
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {EngineError} from '../schema.mjs';
import {writeJson} from '../store.mjs';
import {checkRights} from './rights.mjs';

export const openCatalog = (dir) => {
  const file = path.join(path.resolve(dir), 'catalog.json');
  const all = () => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).items : []);
  const same = (a, b) => (!!a.sha256 && a.sha256 === b.sha256) || (!!a.rights?.itemId && a.rights.provider === b.rights?.provider && a.rights.itemId === b.rights.itemId);
  return {
    all,
    /** {kind, title, tags?, file?, sha256?, rights}. Returns {item, reused}. */
    add(item) {
      if (!item?.kind || !item.rights || !(item.sha256 || item.rights.itemId)) throw new EngineError('BAD_REQUEST', 'an item needs kind, rights and a sha256 or provider item id');
      const items = all();
      const known = items.find((x) => same(x, item));
      if (known) return {item: known, reused: true};
      items.push(structuredClone(item));
      writeJson(file, {schemaVersion: 1, items});
      return {item, reused: false};
    },
    /** Items matching every word; with `intent`, only those whose rights allow it. */
    search(query = '', {kind, intent, limit = 20} = {}) {
      const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
      return all().filter((x) => !kind || x.kind === kind)
        .filter((x) => { const hay = [x.title, ...(x.tags ?? []), x.rights.creator].join(' ').toLowerCase(); return words.every((w) => hay.includes(w)); })
        .filter((x) => !intent || checkRights(x.rights, intent).ok).slice(0, limit);
    },
  };
};
