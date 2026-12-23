// Timeline arithmetic shared by the renderer, caption export and clients. Times are in seconds.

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

/** Seconds of source a video layer plays: its slot length times its speed, starting at `in`. */
export const sourceRange = (scene, layer) => {
  const from = layer.in ?? 0;
  const slot = layer.duration ?? scene.duration - (layer.at ?? 0);
  return {from, to: round(from + slot * (layer.speed ?? 1))};
};

/** Where each audible or visible stretch of one source asset lands on the edited timeline. */
export const sourceSpans = (doc, assetId) =>
  sceneTimes(doc).flatMap(({scene, start}) =>
    (scene.layers ?? []).filter((l) => l.type === 'video' && l.assetId === assetId && l.freezeAt === undefined).map((l) => {
      const {from, to} = sourceRange(scene, l);
      return {sceneId: scene.id, layerId: l.id, from, to, start: round(start + (l.at ?? 0)), speed: l.speed ?? 1, muted: !!l.muted || l.volume === 0};
    }));

/** Every playing stretch of a source on the edited timeline, in edited order: the source-to-edited time map. */
export const sourceTimeMap = (doc, assetId) =>
  sourceSpans(doc, assetId).map((s) => ({sceneId: s.sceneId, layerId: s.layerId, sourceFrom: s.from, sourceTo: s.to,
    start: s.start, end: round(s.start + (s.to - s.from) / s.speed), speed: s.speed, muted: s.muted}));

/** Every edited time at which source second `t` plays; empty when the edit removed it. */
export const toEditedTimes = (doc, assetId, t) =>
  sourceTimeMap(doc, assetId).filter((s) => t >= s.sourceFrom - 0.001 && t < s.sourceTo).map((s) => round(s.start + Math.max(0, t - s.sourceFrom) / s.speed));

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
        const text = words ? words.map((w) => w.text).join(' ') : segment.text;
        cues.push({start: round(span.start + (from - span.from) / span.speed), end: round(span.start + (to - span.from) / span.speed), text});
      }
    }
  }
  for (const {scene, start, end} of sceneTimes(doc)) {
    const lines = scene.narration ?? [];
    let next = start;
    for (const [i, line] of lines.entries()) {
      const at = line.at !== undefined ? start + line.at : next;
      // Without a measured recording, reading speed estimates the length (about 15 characters a second).
      const length = line.seconds ?? Math.max(1, line.text.length / 15);
      const limit = lines[i + 1]?.at !== undefined ? start + lines[i + 1].at : end;
      const stop = Math.min(limit, at + length);
      if (stop > at && line.text) cues.push({start: round(at), end: round(stop), text: line.text});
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

export const toSrt = (cues) => cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`).join('\n');
export const toVtt = (cues) => `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`).join('\n')}`;
export const toTranscriptText = (cues) => cues.map((c) => c.text).join('\n') + '\n';
