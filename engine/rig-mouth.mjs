// Scene mouth cues from the timings of each speaker's lines. Where an aligner supplied phone timings the shapes follow
// the sounds; with word timings only they are guessed from spelling and marked approximate. Nothing here listens to audio.
import {narrationTimes} from './speech-times.mjs';
import {mouthCues} from './audio/word-timings.mjs';

const VISEMES = {closed: 'mm', round: 'oh', wide: 'ee', open: 'aa', teeth: 'ff'};
const round = (t) => Math.round(t * 1000) / 1000;

// ARPABET (stress digits removed) and IPA (length, stress and other marks removed).
const PHONES = Object.entries({
  mm: 'M m', pp: 'P B p b ɓ β', ff: 'F V f v ʋ ɸ ɱ', th: 'TH DH θ ð', ss: 'S Z s z ʦ ʣ ts dz', ch: 'CH JH SH ZH ʃ ʒ tʃ dʒ ʈʃ ɖʒ ɕ ʑ tɕ dʑ ʂ ʐ ʧ ʤ',
  ee: 'IY EY i e ɪj ej', ih: 'IH EH ɪ ɛ ɨ ᵻ T D N L R K G NG HH Y t d n l r k g ŋ h j ɾ ɹ ɽ ɲ ʈ ɖ ɳ ɭ x ɣ c ɟ ç ɡ ɦ q ʔ ʁ',
  aa: 'AA AE AH AY AW a ɑ ɐ æ ʌ ə ɜ ᵊ aj aw', oh: 'OW AO OY ER o ɔ ɒ ɚ ɝ ow ɔj', oo: 'UW UH W u ʊ ʉ w y ø œ',
}).flatMap(([viseme, list]) => list.split(' ').map((phone) => [phone, viseme]));
const VISEME_OF = new Map(PHONES);
const SILENCE = new Set(['', 'sil', 'sp', 'spn', '<eps>']);

/** The mouth shape of one phone, or null when it is not one this table knows. */
export const phoneViseme = (phone) => {
  const text = String(phone ?? '').trim();
  if (SILENCE.has(text.toLowerCase())) return 'rest';
  // A dental t or d shows the tongue at the teeth.
  if (/^[td]\u032a/.test(text.normalize('NFD'))) return 'th';
  if (/^[A-Z]{1,2}[0-2]?$/.test(text)) return VISEME_OF.get(text.replace(/[0-2]$/, '')) ?? null;
  const bare = text.normalize('NFD').replace(/[\p{M}ːˑˈˌʰʱʲʷˠˤʼ]/gu, '');
  return VISEME_OF.get(bare) ?? (bare.length <= 2 ? VISEME_OF.get(bare[0]) : null) ?? null;
};

const fromPhones = (phones) => phones.flatMap(({text, start, end}) => {
  const viseme = phoneViseme(text);
  // An unknown sound still moves the mouth, and says that its shape is a guess.
  return viseme === 'rest' ? [] : [{start, end, viseme: viseme ?? 'ih', approximate: viseme === null}];
});
const fromWords = (words) => mouthCues(words).cues.flatMap(({shape, viseme = VISEMES[shape], start, end}) => (viseme ? [{start, end, viseme, approximate: true}] : []));

/**
 * Cues for one scene. `timings` maps a line id to its words, [{text, start, end}], or to {words, phones} as an
 * aligner returns them, in seconds from the start of that line's recording. Only a speaker with a character in the scene gets cues, so an off-screen narrator moves no mouth.
 * Returns {cues, missing: [line ids without timings], phoneTimed: [line ids], approximate: [line ids], warnings}. A gap between cues is a mouth at rest.
 */
export const sceneMouthCues = (scene, timings = {}) => {
  const onScreen = new Set((scene.layers ?? []).filter((l) => l.type === 'character').map((l) => l.actorId ?? l.character));
  const lines = narrationTimes({assets: [], timeline: {fps: 30, scenes: [scene]}, brief: {}, audio: {}});
  const found = [], missing = [], warnings = [], phoneTimed = [], approximate = [];
  for (const {line, start, end} of lines) {
    const speakerId = line.speakerId ?? scene.speakerId;
    if (!speakerId || !onScreen.has(speakerId) || line.muted || line.volume === 0) continue;
    const given = timings[line.id];
    const phones = Array.isArray(given) ? [] : given?.phones ?? [];
    const words = Array.isArray(given) ? given : given?.words ?? [];
    if (!phones.length && !words.length) { missing.push(line.id); continue; }
    (phones.length ? phoneTimed : approximate).push(line.id);
    // Where the line's length is measured, nothing is shaped past its end.
    const limit = line.seconds === undefined ? scene.duration : Math.min(scene.duration, end);
    for (const {viseme, start: from, end: to, approximate: guessed} of phones.length ? fromPhones(phones) : fromWords(words)) {
      // Timings count from the start of the file; a line that plays part of it starts at `in`.
      const cue = {start: round(Math.max(start, start + from - (line.in ?? 0))), end: round(Math.min(limit, start + to - (line.in ?? 0))), viseme, speakerId, approximate: guessed};
      if (cue.end > cue.start) found.push(cue);
    }
  }
  // A scene holds one cue at a time, so when two people talk at once the one who started keeps the mouth track.
  const cues = [];
  const cut = new Set();
  for (const cue of found.sort((a, b) => a.start - b.start)) {
    const free = cues.at(-1)?.end ?? 0;
    if (cue.start < free - 0.001) cut.add(cue.speakerId);
    if (cue.end > Math.max(cue.start, free)) cues.push({...cue, start: Math.max(cue.start, free)});
  }
  for (const id of cut) warnings.push(`"${id}" speaks over someone else in scene "${scene.id}"; their mouth stays at rest where they overlap`);
  return {cues, missing, phoneTimed, approximate, warnings};
};

/** Scenes whose mouth cues can be written from `timings`, each {sceneId, cues, missing, warnings} for updateScene. */
export const projectMouthCues = (doc, timings) => (doc.timeline?.scenes ?? [])
  .map((scene) => ({sceneId: scene.id, ...sceneMouthCues(scene, timings)}))
  .filter((r) => r.cues.length || r.missing.length);
