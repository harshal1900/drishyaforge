// B-roll: what each moment should show, which held or catalogued item could show it and under what rights, and
// what still has to be supplied. Only relevant, cleared, imported material is proposed; no placeholders.
import {checkRights} from './assets/rights.mjs';
import {keywords} from './editorial-research.mjs';
import {sceneTimes} from './timing.mjs';

const round = (t) => Math.round(t * 100) / 100;
const SHAPE = {landscape: (w, h) => w > h, portrait: (w, h) => h > w, vertical: (w, h) => h > w, square: (w, h) => Math.abs(w / h - 1) <= 0.1};
const isVisual = (x) => x.kind === 'video' || x.kind === 'image';

/** Moments that have no picture: storyboard shots without one, else scenes without one. */
const moments = (doc, storyboard) => {
  const times = sceneTimes(doc);
  return times.flatMap(({scene, start}) => {
    const board = storyboard?.find((s) => s.sceneId === scene.id);
    const said = [scene.title, ...(scene.narration ?? []).map((n) => n.text), ...(scene.layers ?? []).map((l) => l.text)].filter(Boolean).join(' ');
    const covered = (at) => (scene.layers ?? []).some((l) => (isVisual({kind: l.type}) || ['diagram', 'character'].includes(l.type)) && at >= (l.at ?? 0) && at < (l.at ?? 0) + (l.duration ?? scene.duration));
    const spans = board?.shots?.length
      ? board.shots.map((s) => ({at: s.at, seconds: s.seconds, shotId: s.id, direction: s.direction}))
      : [{at: 0, seconds: scene.duration}];
    return spans.filter((s) => !covered(s.at)).map((s) => ({
      sceneId: scene.id, ...(s.shotId ? {shotId: s.shotId} : {}), at: s.at, seconds: s.seconds, time: round(start + s.at),
      query: keywords(`${s.direction?.replace(/^\w+ shot for: /, '') ?? ''} ${said}`).slice(0, 8),
    }));
  });
};

const rank = (item, moment, formats, intent, used) => {
  const hay = keywords([item.name, item.title, item.description, ...(item.tags ?? [])].filter(Boolean).join(' ').replace(/[._-]+/g, ' '));
  const matched = moment.query.filter((w) => hay.some((h) => h === w || h === `${w}s` || `${h}s` === w));
  if (!matched.length) return null; // unrelated material is never offered
  const why = [`matches ${matched.join(', ')}`];
  let score = matched.length / moment.query.length;
  if (item.width && item.height && formats.some((f) => SHAPE[f](item.width, item.height))) { score += 0.2; why.push('fits the shape'); }
  if (item.kind === 'video' && item.duration) {
    if (item.duration >= moment.seconds) { score += 0.1; why.push('long enough'); } else why.push(`only ${item.duration}s of ${moment.seconds}s`);
  }
  if (used.has(item.id)) { score -= 0.3; why.push('already on screen elsewhere'); }
  const check = checkRights(item.rights, intent);
  return {score: round(score), why, rights: check.ok ? {ok: true, obligations: check.obligations} : {ok: false, problems: check.problems}};
};

/**
 * `catalog`: items not yet imported ({id?, kind, title, tags, rights, ...}), e.g. from searchAssets.
 * Returns {moments, ops, requests}. Ops place only imported, rights-cleared assets at exact times.
 */
export const planBroll = (doc, {storyboard = doc.storyboard, catalog = [], intent = {}, perMoment = 3} = {}) => {
  const used = new Set(doc.timeline.scenes.flatMap((s) => (s.layers ?? []).map((l) => l.assetId)).filter(Boolean));
  const taken = new Set([...doc.timeline.scenes.flatMap((s) => [s.id, ...(s.layers ?? []).map((l) => l.id), ...(s.narration ?? []).map((n) => n.id)]), ...doc.audio.music.map((t) => t.id), ...doc.audio.sfx.map((t) => t.id)]);
  let n = 0;
  const newId = () => { while (taken.has(`broll${++n}`)); return `broll${n}`; };
  const ops = [], requests = [], out = [];
  for (const moment of moments(doc, storyboard)) {
    const candidates = [
      ...doc.assets.filter((a) => isVisual(a) && a.id !== doc.brief.brand?.logoAssetId).map((a) => ({item: a, from: 'project'})),
      ...catalog.filter(isVisual).map((c) => ({item: c, from: 'catalog'})),
    ].flatMap(({item, from}) => {
      const ranked = rank(item, moment, doc.brief.formats, intent, used);
      return ranked ? [{...(from === 'project' ? {assetId: item.id} : {title: item.title, itemId: item.rights?.itemId ?? item.sha256}), kind: item.kind, from, ...ranked}] : [];
    }).sort((a, b) => Number(b.rights.ok) - Number(a.rights.ok) || b.score - a.score).slice(0, perMoment);
    const chosen = candidates.find((c) => c.from === 'project' && c.rights.ok);
    if (chosen) {
      used.add(chosen.assetId);
      const scene = doc.timeline.scenes.find((s) => s.id === moment.sceneId);
      const under = (scene.layers ?? []).findIndex((l) => l.type !== 'color');
      ops.push({op: 'addLayer', sceneId: moment.sceneId, index: under < 0 ? (scene.layers ?? []).length : under, layer: {
        id: newId(), type: chosen.kind, assetId: chosen.assetId, at: moment.at, duration: moment.seconds, ...(chosen.kind === 'video' ? {muted: true} : {}), enter: {type: 'fade'},
      }});
    } else {
      const why = candidates.some((c) => c.rights.ok) ? 'import the listed item first' : candidates.length ? 'record the rights of a match, or supply another' : 'nothing relevant is held';
      requests.push({sceneId: moment.sceneId, ...(moment.shotId ? {shotId: moment.shotId} : {}), time: moment.time, seconds: moment.seconds, query: moment.query.join(' '), reason: why});
    }
    out.push({...moment, candidates, ...(chosen ? {chosen: chosen.assetId} : {})});
  }
  return {moments: out, ops, requests};
};
