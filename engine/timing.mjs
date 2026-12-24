// Timeline arithmetic shared by the renderer, caption export and clients. Times are in seconds.
import {isRamped, sourceSeconds, timeAtSource} from './ramp.mjs';
import {joinText} from './text-break.mjs';

const round = (t) => Math.round(t * 1000) / 1000;

/** Each scene with its absolute start and end. A transition plays inside the incoming scene and does not change timing. */
export const sceneTimes = (doc) => {
  let t = 0;
  return doc.timeline.scenes.map((scene) => {
    const start = t;
    t = round(t + scene.duration);
    return {scene, start, end: t};
  });
};

export const totalSeconds = (doc) => sceneTimes(doc).at(-1)?.end ?? 0;

/** Seconds of source a video layer plays: its slot length at its speed or along its ramp, starting at `in`. */
export const sourceRange = (scene, layer) => {
  const from = layer.in ?? 0;
  const slot = layer.duration ?? scene.duration - (layer.at ?? 0);
  return {from, to: round(from + sourceSeconds(layer, slot))};
};

/** Where each audible or visible stretch of one source asset lands on the edited timeline. */
export const sourceSpans = (doc, assetId) =>
  sceneTimes(doc).flatMap(({scene, start}) =>
    (scene.layers ?? []).filter((l) => l.type === 'video' && l.assetId === assetId && l.freezeAt === undefined).map((l) => {
      const {from, to} = sourceRange(scene, l);
      // For a ramped clip `speed` is the average; editedAt() follows the curve itself.
      const slot = l.duration ?? scene.duration - (l.at ?? 0);
      return {sceneId: scene.id, layerId: l.id, from, to, start: round(start + (l.at ?? 0)), speed: isRamped(l) ? (to - from) / slot : l.speed ?? 1, ...(isRamped(l) ? {ramp: l.ramp} : {}), muted: !!l.muted || l.volume === 0};
    }));

/** The edited time at which a span plays source second `t`. */
export const editedAt = (span, t) => span.start + (span.ramp ? timeAtSource(span, t - span.from) : (t - span.from) / span.speed);

/** Every playing stretch of a source on the edited timeline, in edited order: the source-to-edited time map. */
export const sourceTimeMap = (doc, assetId) => [
  ...sourceSpans(doc, assetId).map((s) => ({sceneId: s.sceneId, layerId: s.layerId, sourceFrom: s.from, sourceTo: s.to,
    start: s.start, end: round(editedAt(s, s.to)), speed: s.speed, ...(s.ramp ? {ramp: s.ramp} : {}), muted: s.muted})),
  ...recordingSpans(doc, assetId),
];

/** The stretches of a recording that narration lines play, placed like their captions. */
const recordingSpans = (doc, assetId) => sceneTimes(doc).flatMap(({scene, start}) => {
  let next = start;
  return (scene.narration ?? []).flatMap((line) => {
    const at = line.at !== undefined ? start + line.at : next;
    const known = line.seconds ?? doc.assets?.find((a) => a.id === line.assetId)?.duration;
    const length = known ?? Math.max(1, line.text.length / 15);
    next = at + length + (line.pauseAfter ?? 0);
    if (line.assetId !== assetId || known === undefined) return [];
    const from = line.in ?? 0;
    return [{sceneId: scene.id, lineId: line.id, sourceFrom: from, sourceTo: round(from + length), start: round(at), end: round(at + length), speed: 1, muted: !!line.muted || line.volume === 0}];
  });
});

/** Every edited time at which source second `t` plays; empty when the edit removed it. */
export const toEditedTimes = (doc, assetId, t) =>
  sourceTimeMap(doc, assetId).filter((s) => t >= s.sourceFrom - 0.001 && t < s.sourceTo).map((s) => round(editedAt({...s, from: s.sourceFrom}, Math.max(s.sourceFrom, t))));

/**
 * Transcript words the edit does not play in full: `removed` are not heard at all, `clipped` only partly.
 * Stretches that continue each other in the source (a plain split) count as one.
 */
export const unheardWords = (doc, assetId) => {
  const heard = [];
  for (const s of sourceTimeMap(doc, assetId).filter((x) => !x.muted).sort((a, b) => a.sourceFrom - b.sourceFrom)) {
    const last = heard.at(-1);
    if (last && s.sourceFrom <= last[1] + 0.002) last[1] = Math.max(last[1], s.sourceTo); else heard.push([s.sourceFrom, s.sourceTo]);
  }
  const removed = [], clipped = [];
  for (const word of (doc.transcripts?.[assetId]?.segments ?? []).flatMap((s) => (s.words?.length ? s.words : [s]))) {
    if (heard.some(([a, b]) => word.start >= a - 0.002 && word.end <= b + 0.002)) continue;
    (heard.some(([a, b]) => word.start < b - 0.002 && word.end > a + 0.002) ? clipped : removed).push({text: word.text, start: word.start, end: word.end});
  }
  return {removed, clipped};
};

/**
 * Caption cues for the edited video: transcript segments of audible source clips, mapped from source time
 * to edited time, plus narration lines. A segment cut in half keeps only the words that are still heard.
 */
export const captionCues = (doc) => {
  const cues = [];
  for (const [assetId, transcript] of Object.entries(doc.transcripts ?? {})) {
    for (const span of sourceSpans(doc, assetId)) {
      if (span.muted) continue;
      for (const segment of transcript.segments) {
        const words = segment.words?.filter((w) => (w.start + w.end) / 2 >= span.from && (w.start + w.end) / 2 < span.to);
        const from = Math.max(span.from, words?.length ? words[0].start : segment.start);
        const to = Math.min(span.to, words?.length ? words.at(-1).end : segment.end);
        if (words ? !words.length : to - from <= 0 || (from + to) / 2 !== Math.min(Math.max((from + to) / 2, span.from), span.to)) continue;
        const text = words ? joinText(words.map((w) => w.text)) : segment.text;
        cues.push({start: round(editedAt(span, from)), end: round(editedAt(span, to)), text});
      }
    }
  }
  const speakers = new Map(doc.brief?.captions?.speakerNames ? (doc.cast ?? []).map((c) => [c.id, c]) : []);
  /** Who to name in front of a narration cue, when captions ask for names. */
  const named = (member) => (member?.name ? {speaker: [...member.name.replace(/\s+/g, ' ').trim()].slice(0, 60).join(''), ...(member.captionColor ? {speakerColor: member.captionColor} : {})} : {});
  for (const {scene, start, end} of sceneTimes(doc)) {
    const lines = scene.narration ?? [];
    let next = start;
    for (const [i, line] of lines.entries()) {
      const at = line.at !== undefined ? start + line.at : next;
      // Without a measured recording, reading speed estimates the length (about 15 characters a second).
      const length = line.seconds ?? Math.max(1, line.text.length / 15);
      const limit = lines[i + 1]?.at !== undefined ? start + lines[i + 1].at : end;
      const stop = Math.min(limit, at + length);
      if (stop > at && line.text) cues.push({start: round(at), end: round(stop), text: line.text, ...named(speakers.get(line.speakerId ?? scene.speakerId))});
      next = stop + (line.pauseAfter ?? 0);
    }
  }
  return cues.sort((a, b) => a.start - b.start);
};

const stamp = (t, separator) => {
  const ms = Math.round(t * 1000);
  const pad = (n, width = 2) => String(Math.floor(n)).padStart(width, '0');
  return `${pad(ms / 3600000)}:${pad((ms / 60000) % 60)}:${pad((ms / 1000) % 60)}${separator}${pad(ms % 1000, 3)}`;
};

/** A cue as written in a text file, with its speaker's name when it carries one. */
// A blank line ends a cue and "-->" starts its timing line, so neither may come from a name or a line of text.
const written = (c) => (c.speaker ? `${c.speaker}: ${c.text}` : c.text).split(/[\r\n]+/).filter((line) => line.trim()).join('\n').replaceAll('-->', '->');
export const toSrt = (cues) => cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${written(c)}\n`).join('\n');
export const toVtt = (cues) => `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${written(c)}\n`).join('\n')}`;
export const toTranscriptText = (cues) => cues.map(written).join('\n') + '\n';
