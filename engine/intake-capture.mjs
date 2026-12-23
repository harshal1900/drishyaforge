// Plans a tutorial capture for capture/capture.mjs. It only writes down what a person listed. Nothing is run, no
// server command is taken or made up, and terminal or test output exists only if it was really supplied or captured.
import {applyOps} from './ops.mjs';
import {EngineError, ID} from './schema.mjs';

const bad = (message) => { throw new EngineError('BAD_REQUEST', `capture: ${message}`); };
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const short = (v, what, max = 300) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : bad(`${what} needs 1 to ${max} characters`));
const only = (value, keys, what) => {
  const extra = Object.keys(value ?? bad(`${what} is missing`)).find((k) => !keys.includes(k));
  if (extra) bad(`"${extra}" is not allowed in ${what}`);
};

const checkUrl = (value, allowRemote) => {
  let url;
  try { url = new URL(short(value, 'url', 2000)); } catch { bad('url must be a full web address'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) bad('url must be a plain http or https address without sign-in details or a query');
  if (!LOCAL.has(url.hostname) && allowRemote !== true) bad(`${url.hostname} is not on this machine; the person must allow that site`);
  return url.href;
};

/**
 * `scenarios`: [{name, record?, steps: [{waitFor?, click?, shot?, mark?, pause?, says?}]}]; `terminal`:
 * [{command, output?}]. Returns {config, configText, needs, captions}. The person saves and runs it themselves.
 */
export const planCapture = ({episode, url, scenarios = [], terminal = [], allowRemote} = {}) => {
  if (!ID.test(episode ?? '')) bad('episode must be a simple folder name');
  if (!Array.isArray(scenarios) || scenarios.length > 10 || !Array.isArray(terminal) || terminal.length > 30) bad('give at most 10 scenarios and 30 commands');
  const needs = [], captions = [];
  const listed = scenarios.map((scenario) => {
    only(scenario, ['name', 'record', 'steps'], 'a scenario');
    const name = ID.test(scenario.name ?? '') ? scenario.name : bad('each scenario needs a simple name');
    if (!Array.isArray(scenario.steps) || !scenario.steps.length || scenario.steps.length > 40) bad('a scenario needs 1 to 40 steps');
    const steps = scenario.steps.map((step) => {
      only(step, ['waitFor', 'click', 'shot', 'mark', 'pause', 'says'], 'a step');
      const out = {};
      if (step.waitFor !== undefined) out.waitFor = short(step.waitFor, 'waitFor');
      if (step.click !== undefined) out.click = short(step.click, 'click');
      if (step.shot !== undefined) out.shot = ID.test(step.shot) ? step.shot : bad('shot names are simple words');
      if (step.mark !== undefined) out.mark = Object.fromEntries(Object.entries(step.mark).slice(0, 10).map(([k, v]) => [ID.test(k) ? k : bad('mark names are simple words'), short(v, 'mark')]));
      if (step.pause !== undefined) out.pause = step.pause >= 0 && step.pause <= 30_000 ? step.pause : bad('pause is 0 to 30000 ms');
      if (step.says !== undefined) captions.push({scenario: name, shot: out.shot, text: short(step.says, 'says', 500)});
      return out;
    });
    return {name, record: scenario.record === true, steps};
  });
  const demonstrations = terminal.map((t, i) => {
    only(t, ['command', 'output'], 'a terminal entry');
    const command = short(t.command, 'command', 500);
    if (t.output === undefined) needs.push({kind: 'terminal-output', index: i, description: `Run "${command}" yourself and supply its real output or a recording.`});
    return {command, ...(t.output === undefined ? {} : {output: String(t.output).slice(0, 5000), source: 'supplied'})};
  });
  if (!listed.length && !demonstrations.length) bad('list at least one page step or command');
  const config = listed.length ? {url: checkUrl(url, allowRemote), out: `episodes/${episode}/captures`, viewport: {width: 1280, height: 800}, scenarios: listed} : undefined;
  if (config) needs.unshift({kind: 'capture-run', description: `Save the settings as episodes/${episode}/capture.config.mjs and run "npm run capture" on it yourself, with the page already running.`});
  return {config, configText: config && `export default ${JSON.stringify(config, null, 2)};\n`, terminal: demonstrations, needs, captions};
};

const inUnit = (v) => Math.min(1, Math.max(0, v));

/**
 * Scenes from a real capture manifest. `assets` maps each captured file ("screenshots/x.png") to the id it was
 * imported as; a file not imported is reported, not replaced. A marked element is zoomed into.
 */
export const planFromCapture = (doc, {manifest, assets = {}, captions = []} = {}) => {
  const ops = [], missing = [];
  let n = 0;
  const taken = new Set(doc.timeline.scenes.flatMap((s) => [s.id, ...(s.layers ?? []).map((l) => l.id)]));
  const id = (base) => { while (taken.has(`${base}${++n}`)); return `${base}${n}`; };
  for (const [scenario, result] of Object.entries(manifest?.scenarios ?? {}).slice(0, 10)) {
    const items = result.recording ? [{...result.recording, kind: 'video'}] : (result.screenshots ?? []).map((s) => ({...s, kind: 'image'}));
    for (const item of items.slice(0, 40)) {
      const assetId = assets[item.file];
      const asset = doc.assets.find((a) => a.id === assetId && a.kind === item.kind);
      if (!asset) { missing.push({file: item.file, required: true, description: `Import ${item.file} from the capture folder.`}); continue; }
      const said = captions.filter((c) => c.scenario === scenario && (item.kind === 'video' || c.shot === item.name)).map((c) => c.text);
      const duration = item.kind === 'video' ? Math.max(1, asset.duration ?? item.seconds ?? 4) : Math.max(3, said.join(' ').length / 15);
      const box = Object.values(item.boxes ?? {})[0];
      const zoom = box && [{t: 0, scale: 1, x: 0.5, y: 0.5}, {t: 1, scale: Math.min(2, Math.max(1, 0.5 / Math.max(box.w, box.h, 0.01))), x: inUnit(box.x + box.w / 2), y: inUnit(box.y + box.h / 2)}];
      ops.push({op: 'addScene', scene: {
        id: id('cap'), title: `${scenario} ${item.name ?? 'recording'}`, role: 'demo', duration: Math.round(duration * 100) / 100,
        layers: [{id: id('capl'), type: item.kind, assetId, fit: 'contain', ...(zoom ? {zoom} : {})}],
        narration: said.slice(0, 6).map((text) => ({id: id('capn'), text})),
      }});
    }
  }
  if (ops.length) applyOps(doc, ops);
  return {ops, missing};
};
