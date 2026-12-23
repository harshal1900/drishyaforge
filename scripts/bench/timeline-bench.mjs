// Times the timeline renderer on long videos: from nothing, again, after one line changed and after one shot changed.
// Without --run it only prints the plan. With --run it renders real video, which takes a long while.
//   node scripts/bench/timeline-bench.mjs [--run] [--minutes 1,3,5,15] [--formats landscape]
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {availableParallelism, tmpdir, totalmem} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {render} from '../../engine/render/index.mjs';
import {emptyDocument} from '../../engine/schema.mjs';

const SCENE_SECONDS = 6;
export const benchDocument = (minutes) => {
  const doc = emptyDocument();
  doc.brief.export = {resolution: '1080p'};
  doc.timeline.scenes = Array.from({length: Math.round((minutes * 60) / SCENE_SECONDS)}, (_, i) => ({
    id: `s${i}`, duration: SCENE_SECONDS, layers: [{id: `l${i}`, type: 'title', text: `Part ${i + 1}`}], narration: [{id: `n${i}`, text: `This is line ${i + 1}.`}],
  }));
  return doc;
};

const middle = (doc, change) => {
  const next = structuredClone(doc);
  change(next.timeline.scenes[Math.floor(next.timeline.scenes.length / 2)]);
  return next;
};
/** In order: each starts from the cache the one before it left. */
export const SCENARIOS = [
  ['cold', (doc) => doc],
  ['warm', (doc) => doc],
  ['one-line', (doc) => middle(doc, (s) => { s.narration[0].text = 'This line was changed.'; })],
  ['one-shot', (doc) => middle(doc, (s) => { s.layers[0].text = 'A changed shot'; })],
];

export const runBench = async ({minutes = [1, 3, 5, 15], formats = ['landscape'], deps, log = () => {}}) => {
  const rows = [];
  for (const length of minutes) {
    const dir = mkdtempSync(path.join(tmpdir(), 'df-bench-'));
    try {
      for (const [scenario, edit] of SCENARIOS) {
        const outDir = path.join(dir, scenario), started = performance.now(), cpu = process.cpuUsage();
        await render({projectDir: dir, doc: edit(benchDocument(length)), formats, quality: 'final', outDir}, deps);
        const {metrics} = JSON.parse(readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
        const used = process.cpuUsage(cpu);
        const row = {
          minutes: length, scenario, formats, wallMs: Math.round(performance.now() - started), segments: metrics.segments, reused: metrics.segmentsReused,
          concurrency: metrics.concurrency, stagesMs: metrics.stagesMs,
          // This process only: the browser and FFmpeg are separate processes and are not counted.
          nodeCpuMs: Math.round((used.user + used.system) / 1000), nodePeakRssMb: Math.round(process.resourceUsage().maxRSS / 1024),
        };
        rows.push(row);
        log(JSON.stringify(row));
      }
    } finally {
      rmSync(dir, {recursive: true, force: true});
    }
  }
  return rows;
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const value = (name, fallback) => { const i = process.argv.indexOf(name); return i < 0 ? fallback : process.argv[i + 1].split(','); };
  const options = {minutes: value('--minutes', ['1', '3', '5', '15']).map(Number), formats: value('--formats', ['landscape'])};
  console.log(JSON.stringify({machine: {cpus: availableParallelism(), memoryGb: Math.round(totalmem() / 2 ** 30), platform: `${process.platform}-${process.arch}`}, ...options, scenarios: SCENARIOS.map(([name]) => name)}));
  if (process.argv.includes('--run')) await runBench({...options, log: console.log});
  else console.log('Plan only; nothing was rendered. Add --run to measure.');
}
