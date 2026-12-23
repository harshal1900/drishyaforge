// Versioned shared contracts for all engine workstreams. Lead-owned: workers import, do not edit.
// Additive defaults keep schema 1 projects loadable without migration.

export const CONTRACT_VERSION = '1.1.0';
export const SCHEMA_COMPATIBILITY = {min: 1, current: 1};

export const CAPABILITY_GROUPS = Object.freeze({
  core: ['ENG-06', 'ENG-09', 'ENG-10', 'OUT-05', 'OUT-08', 'OUT-09', 'OUT-13'],
  editorial: ['VID-01', 'VID-02', 'VID-03', 'VID-04', 'VID-05', 'VID-06', 'VID-07', 'VID-08', 'VID-09', 'VID-10', 'VID-11',
    'EDT-09', 'EDT-11', 'EDT-12', 'EDT-13', 'EDT-14', 'EDT-16', 'AI-09', 'AI-10', 'AI-11', 'AI-12', 'AI-13'],
  animation: ['ANI-01', 'ANI-02', 'ANI-03', 'ANI-04', 'ANI-05', 'ANI-06', 'ANI-07', 'ANI-08', 'ANI-09', 'ANI-10',
    'ANI-11', 'ANI-12', 'ANI-13', 'ANI-14', 'ANI-15', 'ANI-17', 'ANI-18'],
  audio: ['AUD-03', 'AUD-04', 'AUD-05', 'AUD-06', 'AUD-07', 'AUD-09', 'AUD-10', 'AUD-13', 'AUD-17', 'AUD-18', 'AUD-19', 'AUD-20'],
  assets: ['AST-05', 'AST-06', 'AST-07', 'AST-08', 'AST-09', 'AST-11', 'AST-14', 'AST-18'],
  performance: ['PERF-06', 'PERF-07', 'PERF-08', 'PERF-09', 'PERF-11', 'PERF-12', 'PERF-13', 'PERF-14'],
  interoperability: ['INT-11', 'INT-12', 'INT-13', 'INT-14', 'INT-15', 'INT-16'],
  cloud: ['CLD-02', 'CLD-03', 'CLD-04', 'CLD-05', 'CLD-06', 'CLD-07', 'CLD-08', 'CLD-09', 'CLD-10'],
  safety: ['SEC-06', 'SEC-07', 'SEC-10', 'SEC-11', 'SEC-12'],
});

export const ALL_IDS = Object.values(CAPABILITY_GROUPS).flat();

export const VISEME_SYLLABLES = Object.freeze(['rest', 'aa', 'ee', 'ih', 'oh', 'oo', 'ff', 'mm', 'pp', 'th', 'ss', 'ch']);
export const AUDIO_TRACK_KINDS = Object.freeze(['voice', 'music', 'ambience', 'sfx']);
export const CAMERA_SHOTS = Object.freeze(['wide', 'mid', 'close', 'insert', 'reaction', 'overhead']);
export const MOTION_CHANNELS = Object.freeze(['idle', 'breath', 'blink', 'walk', 'sit', 'stand', 'reach', 'point', 'gesture', 'headTurn', 'eyeDirection']);

/** Fill optional additive fields on load. Never mutates the stored document. */
export const migrateDocument = (doc) => {
  if (!doc || typeof doc !== 'object') return doc;
  return {
    ...doc,
    cast: doc.cast ?? [],
    sets: doc.sets ?? [],
    characters: doc.characters ?? [],
    continuity: doc.continuity ?? {cast: [], wardrobe: [], sets: [], terms: [], chapters: []},
    storyboard: doc.storyboard ?? [],
    research: doc.research ?? {sources: [], claims: []},
    timing: doc.timing ?? {words: [], alignment: 'unavailable'},
    audio: {
      ...doc.audio,
      tracks: doc.audio?.tracks ?? [],
      beats: doc.audio?.beats ?? [],
      stems: doc.audio?.stems ?? {},
    },
    timeline: {
      ...doc.timeline,
      scenes: (doc.timeline?.scenes ?? []).map((scene) => ({
        ...scene,
        camera: scene.camera ?? {shot: 'wide', track: []},
        actions: scene.actions ?? [],
        mouthCues: scene.mouthCues ?? [],
        speakerId: scene.speakerId ?? null,
      })),
    },
    qa: doc.qa ?? null,
  };
};

/** Report what a backend really supports and what cannot be delivered without it. */
export const negotiate = (requested, supported, {fallback = null} = {}) => {
  const want = Array.isArray(requested) ? requested : [requested];
  const can = new Set(Array.isArray(supported) ? supported : [supported]);
  const accepted = want.filter((item) => can.has(item));
  const unsupported = want.filter((item) => !can.has(item));
  return {
    supported: accepted,
    unsupported,
    fallback: unsupported.length && accepted.length === 0 ? fallback : null,
    warnings: unsupported.map((item) => `${item} is not supported by the configured backend`),
  };
};

/** Human approval is bound to revision, selected outputs and artifact identity. Agent tools never approve. */
export const approvalBinding = ({revision, quality, formats, hash}) => ({
  revision,
  quality,
  formats: [...new Set(formats ?? [])].sort(),
  hash,
});

export const approvalMatches = (approval, expected) => Boolean(
  approval && expected &&
  approval.revision === expected.revision &&
  approval.quality === expected.quality &&
  approval.hash === expected.hash &&
  Array.isArray(approval.formats) &&
  approval.formats.length === expected.formats.length &&
  approval.formats.every((f, i) => f === expected.formats[i]),
);

/** Stable cache key parts for any renderer or audio stage. */
export const dependencyKey = (parts) => JSON.stringify(parts, (_, value) =>
  value === undefined ? null : value instanceof Set ? [...value].sort() : value);
