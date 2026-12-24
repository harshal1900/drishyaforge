// The continuity bible (doc.continuity) checked against the cast, sets, scenes and storyboard, plus the consistency
// of characters across scenes. It compares what the document records; it cannot see the drawn or filmed picture.
//
// Bible entries, all optional and written with the setContinuity operation:
//   cast:     {id, name?, voiceId?, rig?, wardrobe?}   must equal the cast member of that id
//   wardrobe: {castId, name, sceneIds?}                what that member wears, everywhere or in those scenes
//   sets:     {id, name?, sceneIds?}                   the set those scenes play in
//   terms:    {term, avoid: [spelling]}                wording that must not appear in words shown or spoken
//   chapters: {title, sceneIds}                        consecutive scenes; no scene in two chapters
import {outfitIn} from './rig.mjs';
import {EngineError} from './schema.mjs';

const list = (v) => (Array.isArray(v) ? v : []);
const text = (v) => (typeof v === 'string' ? v : '');
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordPattern = (word) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, 'iu');

/** Cast ids that a scene draws, moves or gives a voice to. */
const actorsIn = (scene) => new Set([
  ...list(scene.layers).filter((l) => l.type === 'character').map((l) => l.actorId ?? l.character),
  ...list(scene.actions).flatMap((a) => [a.actorId, a.targetId]),
  ...list(scene.narration).map((n) => n.speakerId),
  scene.speakerId,
].filter(Boolean));

/** Every string a viewer reads or hears, with where it is. */
const wording = (doc) => [
  ...doc.timeline.scenes.flatMap((s, i) => [
    ...list(s.layers).map((l, j) => ({path: `timeline.scenes.${i}.layers.${j}.text`, sceneId: s.id, value: text(l.text)})),
    ...list(s.narration).map((n, j) => ({path: `timeline.scenes.${i}.narration.${j}.text`, sceneId: s.id, value: text(n.text)})),
  ]),
  ...list(doc.storyboard).flatMap((e, i) => [
    {path: `storyboard.${i}.text`, sceneId: e.sceneId, value: text(e.text)},
    ...list(e.turns).map((t, j) => ({path: `storyboard.${i}.turns.${j}.text`, sceneId: e.sceneId, value: text(t?.text)})),
  ]),
  ...Object.entries(doc.transcripts ?? {}).flatMap(([id, t]) => list(t?.segments).map((s, i) => ({path: `transcripts.${id}.segments.${i}.text`, value: text(s?.text)}))),
];

/**
 * {state: 'none' | 'ok' | 'warnings' | 'errors', problems: [{severity, code, path, message, sceneId?}]}.
 * Errors block a final render; warnings are for a person to judge.
 */
export const checkContinuity = (doc) => {
  const problems = [];
  const report = (severity) => (code, path, message, sceneId) => problems.push({severity, code, path, message, ...(sceneId ? {sceneId} : {})});
  const error = report('error'), warn = report('warning');

  const bible = doc.continuity ?? {};
  const cast = new Map(list(doc.cast).map((c) => [c.id, c]));
  const rigs = new Map(list(doc.characters).map((r) => [r?.id, r]));
  const sets = new Map(list(doc.sets).map((s) => [s.id, s]));
  const assets = new Set(list(doc.assets).map((a) => a.id));
  const scenes = list(doc.timeline?.scenes);
  const order = new Map(scenes.map((s, i) => [s.id, i]));
  const sceneById = new Map(scenes.map((s) => [s.id, s]));
  const sceneList = (value, path) => {
    if (value === undefined) return undefined;
    if (!Array.isArray(value)) { error('BAD_ENTRY', path, 'sceneIds must be a list'); return []; }
    return value.filter((id) => order.has(id) || (error('SCENE_UNKNOWN', path, `no scene "${id}"`), false));
  };

  const voiceOf = new Map();
  for (const [i, entry] of list(bible.cast).entries()) {
    const path = `continuity.cast.${i}`;
    const member = cast.get(entry.id);
    if (!member) { error('CAST_UNKNOWN', `${path}.id`, `the bible names "${entry.id}", who is not in the cast`); continue; }
    for (const key of ['name', 'voiceId', 'rig']) {
      if (entry[key] !== undefined && entry[key] !== member[key]) error('CAST_CHANGED', `${path}.${key}`, `${entry.id}: the bible records ${key} "${entry[key]}" but the cast has "${member[key] ?? 'none'}"`);
    }
    if (entry.wardrobe !== undefined && entry.wardrobe !== member.wardrobe?.[0]) error('WARDROBE_MISMATCH', `${path}.wardrobe`, `${entry.id} should wear "${entry.wardrobe}" but the cast has "${member.wardrobe?.[0] ?? 'none'}"`);
    if (entry.voiceId !== undefined) voiceOf.set(entry.id, entry.voiceId);
  }

  const worn = new Map(); // scene and member -> the outfit already required there
  for (const [i, entry] of list(bible.wardrobe).entries()) {
    const path = `continuity.wardrobe.${i}`;
    const member = cast.get(entry.castId);
    if (!member) { error('CAST_UNKNOWN', `${path}.castId`, `"${entry.castId}" is not in the cast`); continue; }
    if (typeof entry.name !== 'string' || !entry.name) { error('BAD_ENTRY', `${path}.name`, 'name the outfit'); continue; }
    const rig = rigs.get(member.rig ?? member.id);
    if (rig && !Object.hasOwn(rig.wardrobe ?? {}, entry.name)) error('WARDROBE_UNKNOWN', `${path}.name`, `rig "${rig.id}" has no wardrobe "${entry.name}"`);
    const named = sceneList(entry.sceneIds, `${path}.sceneIds`);
    for (const id of named ?? scenes.filter((s) => actorsIn(s).has(entry.castId)).map((s) => s.id)) {
      const key = `${id}\0${entry.castId}`;
      if (worn.has(key) && worn.get(key) !== entry.name) error('WARDROBE_CONFLICT', path, `${entry.castId} is given both "${worn.get(key)}" and "${entry.name}" in scene "${id}"`, id);
      worn.set(key, entry.name);
      const scene = scenes.find((s) => s.id === id);
      const wears = scene && outfitIn(doc, scene, entry.castId);
      if (scene && wears !== entry.name) error('WARDROBE_MISMATCH', path, `${entry.castId} should wear "${entry.name}" in scene "${id}" but wears "${wears ?? 'none'}"`, id);
    }
  }

  // Clothes do not change between two scenes in the same place unless the bible records it.
  for (const [i, scene] of scenes.entries()) {
    const before = scenes[i - 1];
    if (!before || !scene.setId || scene.setId !== before.setId) continue;
    const earlier = actorsIn(before);
    for (const id of actorsIn(scene)) {
      if (!earlier.has(id) || !cast.has(id)) continue;
      const [was, is] = [outfitIn(doc, before, id), outfitIn(doc, scene, id)];
      if (was === is || list(bible.wardrobe).some((e) => e?.castId === id && e.name === is && e.sceneIds?.includes(scene.id))) continue;
      warn('OUTFIT_CHANGES', `timeline.scenes.${i}.wardrobe`, `${id} wears "${was ?? 'the usual'}" in scene "${before.id}" and "${is ?? 'the usual'}" in the next scene "${scene.id}", in the same place; record the change in the continuity wardrobe if it is meant`, scene.id);
    }
  }

  for (const [i, entry] of list(bible.sets).entries()) {
    const path = `continuity.sets.${i}`;
    const set = sets.get(entry.id);
    if (!set) { error('SET_UNKNOWN', `${path}.id`, `the project has no set "${entry.id}"`); continue; }
    if (entry.name !== undefined && entry.name !== set.name) error('SET_CHANGED', `${path}.name`, `set "${entry.id}" is recorded as "${entry.name}" but is now "${set.name}"`);
    for (const id of sceneList(entry.sceneIds, `${path}.sceneIds`) ?? []) {
      if (sceneById.get(id).setId !== entry.id) error('SET_MISMATCH', path, `scene "${id}" should play in set "${entry.id}" but has "${sceneById.get(id).setId ?? 'none'}"`, id);
    }
  }

  const words = wording(doc);
  for (const [i, entry] of list(bible.terms).entries()) {
    const path = `continuity.terms.${i}`;
    if (typeof entry.term !== 'string' || !entry.term.trim()) { error('BAD_ENTRY', `${path}.term`, 'give the term as it should be written'); continue; }
    if (entry.avoid !== undefined && !Array.isArray(entry.avoid)) { error('BAD_ENTRY', `${path}.avoid`, 'avoid must be a list'); continue; }
    for (const variant of list(entry.avoid).filter((v) => typeof v === 'string' && v.trim())) {
      const pattern = wordPattern(variant);
      // The wanted term may contain the variant ("Forge" within "Drishya Forge"), which is then fine.
      const wanted = new RegExp(wordPattern(entry.term).source, 'giu');
      for (const w of words) if (pattern.test(w.value.replace(wanted, ' '))) error('TERM_VARIANT', w.path, `write "${entry.term}", not "${variant}"`, w.sceneId);
    }
  }

  const chaptered = new Map();
  for (const [i, entry] of list(bible.chapters).entries()) {
    const path = `continuity.chapters.${i}`;
    if (typeof entry.title !== 'string' || !entry.title.trim()) error('BAD_ENTRY', `${path}.title`, 'a chapter needs a title');
    const ids = sceneList(entry.sceneIds, `${path}.sceneIds`) ?? [];
    if (!ids.length) { error('CHAPTER_EMPTY', `${path}.sceneIds`, 'a chapter needs at least one scene that exists'); continue; }
    for (const id of ids) {
      if (chaptered.has(id)) error('CHAPTER_OVERLAP', path, `scene "${id}" is in two chapters`, id);
      chaptered.set(id, i);
    }
    const at = ids.map((id) => order.get(id));
    if (at.some((n, k) => k && n !== at[k - 1] + 1)) error('CHAPTER_ORDER', path, `the scenes of "${entry.title}" are no longer consecutive and in order`);
  }
  if (chaptered.size) for (const s of scenes) if (!chaptered.has(s.id)) warn('CHAPTER_MISSING', `timeline.scenes.${order.get(s.id)}`, `scene "${s.id}" is in no chapter`, s.id);

  // Characters across scenes, with or without a bible.
  const heard = new Map(); // member -> the voices their lines ask for
  for (const [i, scene] of scenes.entries()) {
    for (const id of actorsIn(scene)) {
      if (cast.size && !cast.has(id)) error('CAST_UNKNOWN', `timeline.scenes.${i}`, `scene "${scene.id}" uses "${id}", who is not in the cast`, scene.id);
    }
    for (const [j, line] of list(scene.narration).entries()) {
      const member = cast.get(line.speakerId);
      if (!member) continue;
      const path = `timeline.scenes.${i}.narration.${j}.voice`;
      const expected = voiceOf.get(member.id) ?? member.voiceId;
      if (line.voice && expected && line.voice !== expected) (voiceOf.has(member.id) ? error : warn)('VOICE_MISMATCH', path, `${member.id} speaks with "${line.voice}" here, not "${expected}"`, scene.id);
      // A line without its own voice is read by the project's narrator, whoever speaks it.
      else if (expected && !line.voice && !line.assetId && expected !== doc.brief?.narration?.voice && doc.brief?.narration?.mode === 'tts') warn('VOICE_NOT_APPLIED', path, `${member.id}'s line has no voice, so it would be read with the narrator's`, scene.id);
      heard.set(member.id, new Set([...(heard.get(member.id) ?? []), line.voice ?? doc.brief?.narration?.voice ?? '']));
    }
  }
  for (const [id, voices] of heard) if (voices.size > 1) warn('VOICE_CHANGES', `cast.${[...cast.keys()].indexOf(id)}`, `${id} is read by different voices: ${[...voices].join(', ')}`);

  // The storyboard must still describe the timeline.
  const boarded = new Set();
  for (const [i, entry] of list(doc.storyboard).entries()) {
    const path = `storyboard.${i}`;
    for (const [j, turn] of list(entry.turns).entries()) {
      if (turn?.speakerId && !cast.has(turn.speakerId)) error('CAST_UNKNOWN', `${path}.turns.${j}.speakerId`, `"${turn.speakerId}" is not in the cast`, entry.sceneId);
    }
    for (const [j, shot] of list(entry.shots).entries()) {
      if (shot?.assetId && !assets.has(shot.assetId)) error('SHOT_ASSET_UNKNOWN', `${path}.shots.${j}.assetId`, `no asset "${shot.assetId}"`, entry.sceneId);
    }
    if (entry.sceneId === undefined) continue;
    const scene = sceneById.get(entry.sceneId);
    if (!scene) { error('SCENE_UNKNOWN', `${path}.sceneId`, `the storyboard describes scene "${entry.sceneId}", which the timeline no longer has`); continue; }
    boarded.add(scene.id);
    const shown = new Set(list(scene.layers).map((l) => l.assetId));
    for (const [j, shot] of list(entry.shots).entries()) {
      if (shot?.assetId && assets.has(shot.assetId) && !shown.has(shot.assetId)) warn('SHOT_NOT_SHOWN', `${path}.shots.${j}`, `scene "${scene.id}" no longer shows the picture this shot names`, scene.id);
    }
    const present = actorsIn(scene);
    for (const turn of list(entry.turns)) {
      if (turn?.speakerId && cast.has(turn.speakerId) && !present.has(turn.speakerId)) warn('SPEAKER_ABSENT', `${path}.turns`, `${turn.speakerId} speaks in the storyboard but not in scene "${scene.id}"`, scene.id);
    }
  }
  if (boarded.size) for (const s of scenes) if (!boarded.has(s.id)) warn('SCENE_NOT_BOARDED', `timeline.scenes.${order.get(s.id)}`, `scene "${s.id}" is not in the storyboard`, s.id);

  const recorded = Object.values(bible).some((v) => list(v).length) || list(doc.storyboard).length || cast.size;
  const state = problems.some((p) => p.severity === 'error') ? 'errors' : problems.length ? 'warnings' : recorded ? 'ok' : 'none';
  return {state, problems};
};

/** Stops a final render while the project contradicts its own continuity record. */
export const assertContinuity = (doc) => {
  const errors = checkContinuity(doc).problems.filter((p) => p.severity === 'error');
  if (errors.length) throw new EngineError('CONTINUITY_ERROR', `continuity: ${errors.slice(0, 3).map((p) => p.message).join('; ')}${errors.length > 3 ? ` (and ${errors.length - 3} more)` : ''}`, errors);
};
