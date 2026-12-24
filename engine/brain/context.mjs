// The only project data that may leave the machine: brief, scene text and asset metadata.
// No media, no file paths, no file names (people put private things in them), transcripts only with consent.

const LOCAL_PATH = /(?:\bfile:\/\/\S+|(?<![\w.])(?:~|[A-Za-z]:)?[\\/](?:Users|home|Volumes|var|tmp|private|mnt|etc)[\\/]\S+)/g;
const SECRET = /\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]{16,}|\bAKIA[A-Z0-9]{16}\b|\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g;

export const scrub = (value) => {
  if (typeof value === 'string') return value.replace(LOCAL_PATH, '[local path]').replace(SECRET, '[secret]');
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v)]));
  return value;
};

const pick = (source, keys) => Object.fromEntries(keys.filter((k) => source?.[k] !== undefined).map((k) => [k, source[k]]));

export const buildContext = (doc, {transcripts = false} = {}) => scrub({
  schemaVersion: doc.schemaVersion,
  brief: pick(doc.brief, ['genre', 'goal', 'audience', 'durationTargetSeconds', 'formats', 'language', 'style', 'captions', 'narration', 'brand', 'export']),
  assets: doc.assets.map((a) => pick(a, ['id', 'kind', 'width', 'height', 'duration', 'hasAudio'])),
  scenes: doc.timeline.scenes.map((s) => ({
    ...pick(s, ['id', 'title', 'role', 'duration', 'transitionIn']),
    layers: (s.layers ?? []).map((l) => pick(l, ['id', 'type', 'assetId', 'text', 'highlight', 'at', 'duration', 'in', 'speed', 'muted', 'volume', 'fit', 'colorGrade', 'opacity', 'box', 'scale', 'rotation', 'fadeIn', 'fadeOut', 'crop', 'focus', 'style', 'formats', 'enter', 'exit', 'zoom', 'freezeAt'])),
    narration: (s.narration ?? []).map((n) => pick(n, ['id', 'text', 'at', 'seconds', 'delivery', 'speed', 'assetId', 'muted', 'volume', 'in', 'out'])),
  })),
  audio: Object.fromEntries(['music', 'sfx'].map((k) => [k, doc.audio[k].map((t) => pick(t, ['id', 'assetId', 'start', 'gainDb', 'fadeIn', 'fadeOut', 'loop', 'muted']))])),
  ...(transcripts ? {transcripts: Object.fromEntries(Object.entries(doc.transcripts ?? {}).map(([id, t]) => [id, t.segments.map((w) => pick(w, ['start', 'end', 'text']))]))} : {}),
});
