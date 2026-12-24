// Times the timeline renderer on long videos: from nothing, again, after one line changed and after one shot changed.
// Without --run it only prints the plan. With --run it renders real video, which takes a long while.
//   node scripts/bench/timeline-bench.mjs [--run] [--minutes 1,3,5,15] [--formats landscape,portrait] [--voice] [--out <file>]
//   node scripts/bench/timeline-bench.mjs compare <baseline.json> <current.json> [--threshold 20]
// Results are written after every row, so a stopped run keeps what it measured.
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {folderBytes} from '../../engine/limits.mjs';
import {engineHash} from '../../engine/render/cache.mjs';
import {render} from '../../engine/render/index.mjs';
import {hostInfo, hostMeter} from '../../engine/render/resources.mjs';
import {emptyDocument, FORMATS} from '../../engine/schema.mjs';
import {root, ws} from '../lib/workspace.mjs';

const SCENE_SECONDS = 6;
/** `voice` has the lines read aloud by the local voice; otherwise they are captions only. */
export const benchDocument = (minutes, {voice = false} = {}) => {
  const doc = emptyDocument(voice ? {narration: {mode: 'tts', voice: 'am_puck', speed: 1, delivery: 'conversational'}} : {});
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

export const runBench = async ({minutes = [1, 3, 5, 15], formats = ['landscape'], voice = false, deps, log = () => {}} = {}) => {
  const rows = [];
  for (const length of minutes) {
    const dir = mkdtempSync(path.join(tmpdir(), 'df-bench-'));
    try {
      for (const [scenario, edit] of SCENARIOS) {
        const outDir = path.join(dir, scenario), started = performance.now(), host = hostMeter({dir});
        const row = {minutes: length, scenario, formats};
        try {
          await render({projectDir: dir, doc: edit(benchDocument(length, {voice})), formats, quality: 'final', outDir}, deps);
          const {metrics} = JSON.parse(readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
          Object.assign(row, {
            wallMs: Math.round(performance.now() - started), segments: metrics.segments, reused: metrics.segmentsReused,
            concurrency: metrics.concurrency, stagesMs: metrics.stagesMs,
            nodeCpuMs: metrics.cpuMs, nodePeakRssBytes: metrics.peakRssBytes,
            // The browser and FFmpeg: sampled while they run, so lower bounds (engine/render/resources.mjs).
            childCpuMs: metrics.childCpuMs, childPeakRssBytes: metrics.childPeakRssBytes ?? null,
            outputBytes: folderBytes(outDir), cacheBytes: folderBytes(path.join(dir, 'cache')),
          });
        } catch (error) {
          row.error = `${error.code ?? error.name}: ${String(error.message).slice(0, 500)}`;
        }
        Object.assign(row, host.stop());
        rows.push(row);
        log(JSON.stringify(row));
        // The later scenarios start from this one's cache.
        if (row.error) break;
      }
    } finally {
      rmSync(dir, {recursive: true, force: true});
    }
  }
  return rows;
};

const commit = () => {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim(); } catch { return null; }
};

/** runBench, keeping a results file up to date. */
export const benchToFile = async (file, options = {}) => {
  const result = {schemaVersion: 1, kind: 'drishyaforge-timeline-bench', startedAt: new Date().toISOString(), commit: commit(), engine: engineHash(),
    machine: hostInfo(), voice: !!options.voice, rows: []};
  const save = () => {
    mkdirSync(path.dirname(file), {recursive: true});
    writeFileSync(`${file}.partial`, `${JSON.stringify(result, null, 2)}\n`);
    renameSync(`${file}.partial`, file);
  };
  save();
  await runBench({...options, log: (line) => { result.rows.push(JSON.parse(line)); save(); options.log?.(line); }});
  result.finishedAt = new Date().toISOString();
  save();
  return result;
};

/** Figures where more is worse, with the smallest change worth reporting (small numbers vary by chance). */
const COMPARED = {wallMs: 1000, nodePeakRssBytes: 50e6, childPeakRssBytes: 100e6, outputBytes: 1e6, cacheBytes: 1e6};

/** Two results files. A row that got worse by more than `threshold` (0.2 = 20 %), failed or vanished is a regression. */
export const compareBench = (before, after, {threshold = 0.2} = {}) => {
  const key = (r) => `${r.minutes} min ${r.scenario} ${[r.formats].flat().join('+')}`;
  const now = new Map(after.rows.map((r) => [key(r), r]));
  const changes = [], regressions = [];
  for (const old of before.rows.filter((r) => !r.error)) {
    const row = now.get(key(old));
    if (!row || row.error) { regressions.push({row: key(old), reason: row ? row.error : 'not measured'}); continue; }
    for (const [figure, floor] of Object.entries(COMPARED)) {
      if (!(old[figure] > 0) || !(row[figure] >= 0)) continue;
      const change = {row: key(old), figure, before: old[figure], after: row[figure], ratio: Number((row[figure] / old[figure]).toFixed(3))};
      changes.push(change);
      if (row[figure] - old[figure] > Math.max(floor, old[figure] * threshold)) regressions.push({...change, reason: 'worse'});
    }
  }
  // Figures from different machines or settings say little about the code.
  const differs = ['platform', 'arch', 'cpus', 'cpuModel', 'memoryBytes'].filter((k) => before.machine?.[k] !== after.machine?.[k]);
  if (before.voice !== after.voice) differs.push('voice');
  return {comparable: !differs.length, differs, changes, regressions};
};

const main = async (args) => {
  const value = (name, fallback) => {
    const i = args.indexOf(name);
    if (i < 0) return fallback;
    if (args[i + 1] === undefined || args[i + 1].startsWith('--')) throw new Error(`${name} needs a value`);
    return args[i + 1];
  };
  if (args[0] === 'compare') {
    const [before, after] = args.slice(1, 3).map((file) => JSON.parse(readFileSync(path.resolve(file), 'utf8')));
    const result = compareBench(before, after, {threshold: Number(value('--threshold', 20)) / 100});
    console.log(JSON.stringify(result, null, 2));
    return result.regressions.length ? 1 : 0;
  }
  const minutes = String(value('--minutes', '1,3,5,15')).split(',').map(Number);
  const formats = String(value('--formats', 'landscape')).split(',');
  if (!minutes.every((m) => m > 0 && m <= 60)) throw new Error('--minutes takes numbers up to 60, e.g. 1,3,5,15');
  if (!formats.every((f) => FORMATS.includes(f))) throw new Error(`--formats takes ${FORMATS.join(', ')}`);
  const voice = args.includes('--voice');
  console.log(JSON.stringify({machine: hostInfo(), minutes, formats, voice, scenarios: SCENARIOS.map(([name]) => name)}));
  if (!args.includes('--run')) { console.log('Plan only; nothing was rendered. Add --run to measure.'); return 0; }
  const file = path.resolve(value('--out', ws(`outputs/bench/timeline-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)));
  const result = await benchToFile(file, {minutes, formats, voice, log: console.log});
  console.log('results:', file);
  return result.rows.some((r) => r.error) ? 1 : 0;
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { process.exitCode = await main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 2; }
}
