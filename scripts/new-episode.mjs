// Starts a new private episode folder. Usage: npm run new -- <short-id> "<subject>"
import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
import {at} from './lib/studio.mjs';

const [id, subject] = process.argv.slice(2);
if (!/^[a-z0-9-]+$/.test(id ?? '') || !subject) throw new Error('Usage: npm run new -- <short-id> "<subject>"   (id: lowercase letters, numbers, dashes)');
const dir = at(`episodes/${id}`);
if (existsSync(dir)) throw new Error(`episodes/${id} already exists`);
mkdirSync(`${dir}/publish`, {recursive: true});
const write = (name, value) => writeFileSync(`${dir}/${name}`, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n');
write('project.json', {title: subject, subject, keywords: [], audience: 'general', language: 'en', profile: 'explainer', duration: {targetSeconds: 90}, platforms: ['youtube', 'linkedin'], voice: {pronunciations: {}}});
write('episode.json', {episode: id, take: 'v1', scenes: []});
write('sources.json', {sources: []});
write('publish/youtube.md', '## Title\n\n## Description\n\n## Tags\n\n## Pinned comment\n');
write('publish/linkedin.md', '## Post\n\n## First comment\n');
write('thumbnails.json', {shared: {note: '', subtitle: ''}, designs: {a: {design: 'title', title: ''}}});
console.log(`created episodes/${id}`);
