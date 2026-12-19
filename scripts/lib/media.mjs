// Checks supplied pictures and clips used by `media` views: the file exists, its size is stated, boxes fit, and its origin is recorded.
// The record is assets/provenance.json: {"files": {"assets/moon.jpg": {"title", "author", "source", "license", "origin"}}}.
// origin is "original", "redistributable", "supplied" or "generated" (made by a provider). It records a claim; it does not verify it.
import {existsSync} from 'node:fs';
import path from 'node:path';
import {readJson} from './studio.mjs';

const inside = (b) => b && [b.x, b.y, b.w, b.h].every(Number.isFinite) && b.w > 0 && b.h > 0 && b.x >= 0 && b.y >= 0 && b.x + b.w <= 1.0001 && b.y + b.h <= 1.0001;
export const ORIGINS = ['original', 'redistributable', 'supplied', 'generated'];

export const mediaProblems = (spec, dir) => {
  const problems = [];
  const recordFile = path.join(dir, 'assets', 'provenance.json');
  let records;
  for (const s of spec.scenes ?? []) {
    for (const beat of s.template === 'story' ? (s.props?.beats ?? []) : []) {
      if (beat.view !== 'media') continue;
      const where = `scene "${s.id}" media`;
      if (!beat.layers?.length) problems.push(`${where}: needs at least one layer`);
      for (const layer of beat.layers ?? []) {
        const prefix = `episodes/${spec.episode}/`;
        if (!layer.file?.startsWith(`${prefix}assets/`) || layer.file.includes('..')) { problems.push(`${where}: file "${layer.file}" must be ${prefix}assets/<name>`); continue; }
        const local = layer.file.slice(prefix.length);
        if (!existsSync(path.join(dir, local))) problems.push(`${where}: ${local} does not exist`);
        if (!(layer.width > 0 && layer.height > 0)) problems.push(`${where}: ${local} needs its width and height`);
        for (const [key, box] of [['box', layer.box], ['crop', layer.crop], ['portrait.box', layer.portrait?.box], ['portrait.crop', layer.portrait?.crop]]) if (box && !inside(box)) problems.push(`${where}: ${local} ${key} must lie within 0 to 1`);
        records ??= existsSync(recordFile) ? readJson(recordFile).files ?? {} : {};
        const r = records[local];
        if (!r) problems.push(`${where}: ${local} has no record in assets/provenance.json`);
        else {
          if (!ORIGINS.includes(r.origin)) problems.push(`${where}: ${local} origin must be ${ORIGINS.join(', ')}`);
          if (!r.license || !r.author || !r.source) problems.push(`${where}: ${local} record needs author, source and license`);
        }
      }
      for (const c of [...(beat.camera ?? []), ...(beat.portraitCamera ?? [])]) if (c.box && !inside(c.box)) problems.push(`${where}: camera box must lie within 0 to 1`);
    }
  }
  return problems;
};
