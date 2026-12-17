// Your private record of what you have made, kept in <workspace>/history/history.json (never committed).
//   npm run history                      list episodes
//   npm run history -- check "<topic>"   find similar earlier topics
//   npm run history -- add <folder> [status]   record or update an episode
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {at, loadEpisode, resolvePath, ws} from './lib/studio.mjs';

const stop = new Set('a an and are as at be by for from how in is it its of on or the this to what why with your you explained explaining explain video tutorial guide introduction intro about minute minutes short new create make'.split(' '));
export const words = (text) => new Set((text.toLowerCase().normalize('NFKC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => !stop.has(w)).map((w) => w.replace(/(?<=\p{L}{3})s$/u, '')));

// Share of the smaller topic's words found in the other: 1 means one contains the other.
export const similarity = (a, b) => {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  return [...x].filter((w) => y.has(w)).length / Math.min(x.size, y.size);
};
export const similar = (episodes, topic, threshold = 0.5) =>
  episodes
    .map((e) => ({...e, score: Math.max(...[e.topic, e.title, (e.keywords ?? []).join(' ')].map((t) => similarity(topic, t ?? ''))) }))
    .filter((e) => e.score >= threshold)
    .sort((a, b) => b.score - a.score);

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const file = process.env.HISTORY_FILE ?? ws('history/history.json');
  const history = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {episodes: []};
  const [command, argument, status] = process.argv.slice(2);
  const line = (e) => `${String(e.number).padStart(3, '0')}  ${e.date}  ${e.status.padEnd(10)} ${e.title}`;
  if (!command || command === 'list') console.log(history.episodes.map(line).join('\n') || 'No episodes recorded yet.');
  else if (command === 'check') {
    if (!argument) throw new Error('Give the topic in quotes');
    const found = similar(history.episodes, argument);
    console.log(found.length ? `Possible duplicates (check before going on):\n${found.map((e) => `${line(e)}  (${Math.round(e.score * 100)}% word match)`).join('\n')}` : 'No similar topic found.');
  } else if (command === 'add') {
    const {project, spec} = loadEpisode(argument);
    const old = history.episodes.find((e) => e.id === spec.episode);
    const entry = {
      number: old?.number ?? Math.max(0, ...history.episodes.map((e) => e.number)) + 1,
      id: spec.episode, title: project.title, topic: project.subject, keywords: project.keywords ?? [],
      status: status ?? old?.status ?? 'produced', date: old?.date ?? new Date().toISOString().slice(0, 10),
      folder: path.relative(resolvePath(argument).startsWith(ws() + path.sep) ? ws() : at('.'), resolvePath(argument)),
    };
    if (old) Object.assign(old, entry);
    else history.episodes.push(entry);
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(file, JSON.stringify(history, null, 2) + '\n');
    console.log(line(entry));
  } else throw new Error('Use: list, check "<topic>", or add <folder> [status]');
}
