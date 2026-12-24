// Turns a whole project document (examples/second-draft/spec.json) into the edit operations that build it, so it can
// be loaded through the CLI, REST or MCP like any other edit. Text only. Usage: node scripts/spec-ops.mjs <spec.json>
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const specOps = (spec) => [
  {op: 'updateBrief', changes: spec.brief},
  {op: 'setCharacters', characters: spec.characters ?? []},
  {op: 'setCast', cast: spec.cast ?? []},
  {op: 'setSets', sets: spec.sets ?? []},
  ...spec.timeline.scenes.map((scene) => ({op: 'addScene', scene})),
  ...(spec.storyboard?.length ? [{op: 'setStoryboard', storyboard: spec.storyboard}] : []),
];

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (!process.argv[2]) throw new Error('Usage: node scripts/spec-ops.mjs <spec.json>');
  console.log(JSON.stringify({ops: specOps(JSON.parse(readFileSync(process.argv[2], 'utf8')))}, null, 1));
}
