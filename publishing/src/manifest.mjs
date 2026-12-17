// The publishing manifest (<episode>/publish/publish.json) and its content fingerprint.
import {existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {canonical, fileHash, refuse, sha256} from './util.mjs';
import {outputDir} from '../../scripts/lib/workspace.mjs';

export const PLATFORMS = ['youtube', 'linkedin'];
export const manifestPath = (folder) => path.join(folder, 'publish', 'publish.json');

/** Where an episode's `out/…` files are: the workspace's outputs, else out/ beside the episode. */
export const outputsOf = (folder) => {
  const file = path.join(folder, 'episode.json');
  const id = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).episode : null;
  return /^[\w-]+$/.test(id ?? '') && existsSync(outputDir(id)) ? outputDir(id) : path.join(folder, 'out');
};

const sections = (file) => {
  const out = {};
  if (!existsSync(file)) return out;
  for (const part of readFileSync(file, 'utf8').split(/^## /m).slice(1)) {
    const [name, ...rest] = part.split('\n');
    out[name.trim()] = rest.join('\n').trim();
  }
  return out;
};

/** Builds a first manifest from the files an episode already has. Disclosures are left unanswered on purpose. */
export const draftManifest = (folder) => {
  const read = (name, fallback) => (existsSync(path.join(folder, name)) ? JSON.parse(readFileSync(path.join(folder, name), 'utf8')) : fallback);
  const project = read('project.json', {});
  const outputs = outputsOf(folder);
  const out = existsSync(outputs) ? readdirSync(outputs) : [];
  const thumbDir = path.join(outputs, 'thumbnails');
  const thumbnails = existsSync(thumbDir) ? readdirSync(thumbDir).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort().map((f) => `out/thumbnails/${f}`) : [];
  const pick = (format, ext) => { const f = out.find((n) => n.endsWith(`-${format}.${ext}`)); return f ? `out/${f}` : null; };
  const yt = sections(path.join(folder, 'publish', 'youtube.md'));
  const li = sections(path.join(folder, 'publish', 'linkedin.md'));
  return {
    schema: 1,
    episode: path.basename(path.resolve(folder)),
    title: project.title ?? path.basename(folder),
    language: project.language ?? 'en',
    assets: {
      videos: {landscape: pick('landscape', 'mp4'), portrait: pick('portrait', 'mp4')},
      subtitles: {landscape: pick('landscape', 'srt'), portrait: pick('portrait', 'srt')},
      thumbnails,
    },
    platforms: {
      youtube: {
        enabled: true, video: 'landscape', thumbnail: thumbnails.find((t) => t.includes('1920x1080')) ?? null,
        title: yt.Title ?? '', description: yt.Description ?? '',
        tags: (yt.Tags ?? '').split(',').map((t) => t.trim()).filter(Boolean),
        comment: yt['Pinned comment'] ?? '', visibility: 'private', scheduleAt: null,
      },
      linkedin: {
        enabled: true, video: 'portrait', thumbnail: thumbnails.find((t) => t.includes('1080x1350')) ?? null,
        text: li.Post ?? '', comment: li['First comment'] ?? '', scheduleAt: null,
      },
    },
    references: (read('sources.json', {sources: []}).sources ?? []).map((s) => ({title: s.title, url: s.url})),
    disclosures: {madeForKids: null, syntheticMedia: null, paidPromotion: null},
    preferences: {notify: ['mock-email'], retryLimit: 3, retentionDays: 30},
  };
};

export const loadManifest = (folder) => JSON.parse(readFileSync(manifestPath(folder), 'utf8'));
export const saveManifest = (folder, manifest) => writeFileSync(manifestPath(folder), `${JSON.stringify(manifest, null, 2)}\n`);

export const assetList = (m) => [...new Set([
  ...Object.values(m.assets?.videos ?? {}), ...Object.values(m.assets?.subtitles ?? {}), ...(m.assets?.thumbnails ?? []),
].filter(Boolean))].sort();

const TYPES = {videos: /\.mp4$/i, subtitles: /\.srt$/i, thumbnails: /\.(png|jpe?g)$/i};
/** A plain path below the episode folder: no "..", no drive or leading slash, no hidden files. */
const plain = (p) => typeof p === 'string' && !path.isAbsolute(p) && !p.includes('\\') && !p.includes(':') && p.split('/').every((s) => s && !s.startsWith('.'));
const zoned = (t) => /(Z|[+-]\d\d:?\d\d)$/.test(t) && !Number.isNaN(Date.parse(t));

/** Resolves an asset and refuses anything that leads outside the episode folder. */
export const assetPath = (folder, relative) => {
  if (!plain(relative)) refuse(`File is outside the episode folder or has an unsafe name: ${relative}`);
  const [base, rest] = relative.startsWith('out/') ? [outputsOf(folder), relative.slice(4)] : [folder, relative];
  const file = path.resolve(base, rest);
  if (!existsSync(file) || !statSync(file).isFile()) refuse(`Missing file: ${relative}`);
  const inside = path.relative(realpathSync(base), realpathSync(file));
  if (inside.startsWith('..') || path.isAbsolute(inside)) refuse(`File is outside the episode folder: ${relative}`);
  return file;
};

export const problems = (m) => {
  const out = [];
  const need = (ok, text) => { if (!ok) out.push(text); };
  need(m.schema === 1, 'Unknown manifest format');
  need(/^[a-z0-9][a-z0-9-]*$/.test(m.episode ?? ''), 'Episode id must use lower-case letters, numbers and dashes');
  const enabled = PLATFORMS.filter((p) => m.platforms?.[p]?.enabled);
  need(enabled.length, 'Choose at least one platform');
  need(Object.keys(m.platforms ?? {}).every((p) => PLATFORMS.includes(p)), 'Unknown platform');
  for (const [kind, pattern] of Object.entries(TYPES)) {
    for (const file of Object.values(m.assets?.[kind] ?? {}).filter(Boolean)) need(plain(file) && pattern.test(file), `${kind}: "${file}" is not an allowed file (wrong type, or outside the episode folder)`);
  }
  for (const p of enabled) {
    const c = m.platforms[p];
    need(m.assets?.videos?.[c.video], `${p}: the chosen video does not exist`);
    need(!c.thumbnail || m.assets.thumbnails.includes(c.thumbnail), `${p}: unknown thumbnail`);
    need(!c.scheduleAt || zoned(c.scheduleAt), `${p}: schedule time must be a date with a time zone, such as 2027-01-31T18:00:00+05:30`);
  }
  if (enabled.includes('youtube')) {
    const y = m.platforms.youtube;
    need(y.title && y.title.length <= 100, 'YouTube title: 1 to 100 characters');
    need(y.description.length <= 5000, 'YouTube description: at most 5000 characters');
    need(y.tags.join(',').length <= 500, 'YouTube tags: at most 500 characters');
    need(!/[<>]/.test(y.title + y.description), 'YouTube text cannot contain < or >');
    need(['private', 'unlisted', 'public'].includes(y.visibility), 'YouTube visibility: private, unlisted or public');
    need(!y.scheduleAt || y.visibility === 'public', 'A scheduled YouTube video must have visibility "public" (it stays private until then)');
  }
  if (enabled.includes('linkedin')) {
    const l = m.platforms.linkedin;
    need(l.text && l.text.length <= 3000, 'LinkedIn post: 1 to 3000 characters');
    need(l.comment.length <= 1250, 'LinkedIn first comment: at most 1250 characters');
  }
  return out;
};

export const unanswered = (m) => Object.entries(m.disclosures ?? {}).filter(([, v]) => typeof v !== 'boolean').map(([k]) => k);

/** The content version: the manifest plus the bytes of every file it names. */
export const fingerprint = (folder, manifest = loadManifest(folder)) => {
  const files = Object.fromEntries(assetList(manifest).map((a) => [a, fileHash(assetPath(folder, a))]));
  return {version: sha256(canonical({manifest, files})), files, manifest};
};
