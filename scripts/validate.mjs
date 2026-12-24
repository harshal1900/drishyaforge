// Checks an episode before and after rendering: script, sources and publication text.
// Usage: npm run validate -- <episode folder> [--publish] [--online]
//   --publish  also require the YouTube/LinkedIn text and thumbnails   --online  also open each source address
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {resolve} from './lib/creative.mjs';
import {mediaProblems} from './lib/media.mjs';
import {config, loadEpisode, outputDir, readJson} from './lib/studio.mjs';
import {source} from '../engine/ts.mjs';

const {sceneTypes} = await source('registry.ts');

const views = ['app', 'media', 'code', 'map', 'compare', 'tree', 'headline', 'transform', 'video'];

export const sections = (text) => Object.fromEntries(text.split(/^## /m).slice(1).map((part) => [part.split('\n')[0].trim(), part.slice(part.indexOf('\n') + 1).trim()]));

export const validate = (folder, {publish = false} = {}) => {
  const {dir, project, spec} = loadEpisode(folder);
  const problems = [];
  let resolved = {plain: true, project, spec, video: null, formats: []};
  try {
    resolved = resolve({project, spec});
    problems.push(...resolved.problems.filter((p) => !p.startsWith('unknown template')));
  } catch (error) { problems.push(error.message); }
  const need = (ok, message) => ok || problems.push(message);
  // A profile may supply the audience and language.
  for (const key of ['title', 'subject', 'audience', 'language']) need(resolved.project[key], `project.json: "${key}" is missing`);
  need(spec.scenes?.length, 'episode.json: there are no scenes');
  const ids = new Set();
  for (const s of spec.scenes ?? []) {
    need(s.id && !ids.has(s.id), `scene "${s.id}": each scene needs its own id`);
    ids.add(s.id);
    need(sceneTypes[s.template], `scene "${s.id}": unknown template "${s.template}" (${Object.keys(sceneTypes).join(', ')})`);
    for (const beat of s.template === 'story' ? (s.props?.beats ?? []) : []) need(views.includes(beat.view), `scene "${s.id}": unknown view "${beat.view}" (${views.join(', ')})`);
  }
  problems.push(...mediaProblems(spec, dir));
  // Kokoro speaks roughly 2.6 words a second at speed 1.
  const spoken = (spec.scenes ?? []).flatMap((s) => s.say ?? s.dialogue?.map((l) => l.say) ?? []).join(' ').split(/\s+/).filter(Boolean).length;
  const estimate = Math.round(spoken / 2.6 + (spec.scenes?.length ?? 0));
  const target = resolved.project.duration?.targetSeconds;
  if (target && /^en/.test(project.language)) need(Math.abs(estimate - target) <= target * 0.25, `script is about ${estimate} s (${spoken} words) but the target is ${target} s`);

  const file = path.join(dir, 'sources.json');
  const sources = existsSync(file) ? readJson(file).sources ?? [] : [];
  // Invented stories have no facts to source.
  need(sources.length || resolved.video?.fiction, 'sources.json: no sources listed');
  for (const s of sources) {
    need(/^https:\/\//.test(s.url ?? ''), `source "${s.title}": needs an https address`);
    need(/^\d{4}-\d{2}-\d{2}$/.test(s.accessed ?? ''), `source "${s.title}": needs the date it was read (accessed)`);
    need(s.publisher && s.claims?.length, `source "${s.title}": needs a publisher and the claims it supports`);
  }

  if (publish) {
    const read = (name) => (existsSync(path.join(dir, name)) ? sections(readFileSync(path.join(dir, name), 'utf8')) : {});
    const wanted = {youtube: ['publish/youtube.md', {Title: 100, Description: 5000, Tags: 500, 'Pinned comment': 10000}], linkedin: ['publish/linkedin.md', {Post: 3000, 'First comment': 1250}]};
    for (const platform of project.platforms ?? []) {
      const [name, limits] = wanted[platform] ?? [];
      if (!name) continue;
      const found = read(name);
      for (const [heading, limit] of Object.entries(limits)) need(found[heading] && found[heading].length <= limit, `${name}: "${heading}" must be filled in, at most ${limit} characters`);
    }
    for (const format of resolved.formats) {
      const {width, height} = config().output.formats[format];
      need(existsSync(path.join(outputDir(spec.episode), 'thumbnails', `thumbnail-a-${width}x${height}.png`)), `thumbnail ${width}x${height} has not been rendered`);
    }
  }
  return {problems, words: spoken, estimate, sources};
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [folder, ...flags] = process.argv.slice(2);
  const {problems, words, estimate, sources} = validate(folder, {publish: flags.includes('--publish')});
  if (flags.includes('--online')) {
    for (const s of sources) {
      const status = await fetch(s.url, {signal: AbortSignal.timeout(20000)}).then((r) => r.status, (e) => e.message);
      console.log(status === 200 ? 'PASS' : 'WARN', `${s.url} → ${status}`);
    }
  }
  console.log(`script: ${words} words, about ${estimate} s`);
  console.log(problems.length ? problems.map((p) => `FAIL ${p}`).join('\n') : 'PASS all checks (whether each claim is true still needs reading the sources)');
  process.exit(problems.length ? 1 : 0);
}
