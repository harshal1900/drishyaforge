// The whole soundtrack, placed on absolute time so loops and ducking are continuous across scenes.
import {Audio, Sequence, useVideoConfig} from 'remotion';
import {clipAudio, duckGain, isSilent, itemEnd, itemGain, musicGain, narrationTimes, partFrames, speechIntervals} from './audio';
import {totalFrames} from './plan';
import {fileSrc} from './source';
import type {Doc} from './types';

export const Soundtrack = ({doc, files, stem}: {doc: Doc; files: Record<string, string>; stem?: 'source' | 'narration' | 'music' | 'sfx'}) => {
  // A stem keeps the gains and ducking of the full mix; it only leaves the other kinds out.
  const wanted = (kind: string) => !stem || stem === kind;
  const {fps} = useVideoConfig();
  const total = totalFrames(doc) / fps;
  const speech = speechIntervals(doc);
  const narrated = narrationTimes(doc).filter((n) => n.line.assetId && !isSilent(n.line)).map((n): [number, number] => [n.start, n.end]);
  const duckDb = doc.audio.mix?.duckDb ?? -12;
  const asset = (id: string) => doc.assets.find((a) => a.id === id);
  const src = (id: string) => {
    if (!files[id]) throw new Error(`No staged file for asset "${id}"`);
    return fileSrc(files[id]);
  };
  const frames = (seconds: number) => Math.round(seconds * fps);
  return (
    <>
      {wanted('source') && clipAudio(doc).map(({layer: l, from, frames: length, gain}) => {
        // An inserted clip's own sound gives way to narration; footage that is the speech does not.
        const ducks = !doc.transcripts?.[l.assetId!] && doc.brief.narration?.mode !== 'original';
        return (
          <Sequence key={`${l.id}-${from}`} from={from} durationInFrames={length}>
            <Audio src={src(l.assetId!)} trimBefore={frames(l.in ?? 0)} playbackRate={l.speed ?? 1} volume={ducks ? (f) => gain(f) * duckGain((from + f) / fps, narrated, duckDb) : gain} />
          </Sequence>
        );
      })}
      {wanted('narration') && narrationTimes(doc).filter((n) => n.line.assetId && !isSilent(n.line)).map((n) => {
        if (n.line.in === undefined && n.line.out === undefined) return <Sequence key={n.line.id} from={frames(n.start)}><Audio src={src(n.line.assetId!)} volume={n.line.volume ?? 1} /></Sequence>;
        // Part of a recording: trimmed to it, with the cut edges softened.
        const part = partFrames(n.line, n.start, n.end, fps);
        return (
          <Sequence key={n.line.id} from={part.from} durationInFrames={part.frames}>
            <Audio src={src(n.line.assetId!)} trimBefore={part.trimBefore}
              volume={(f) => (n.line.volume ?? 1) * ((n.line.in && f === 0) || (n.line.out !== undefined && f >= part.frames - 1) ? 0.5 : 1)} />
          </Sequence>
        );
      })}
      {(['music', 'sfx'] as const).filter(wanted).flatMap((track) => (doc.audio[track] ?? []).map((item) => {
        const from = frames(item.start ?? 0);
        const end = itemEnd(item, asset(item.assetId)?.duration, total);
        if (frames(end) <= from) return null;
        return (
          <Sequence key={item.id} from={from} durationInFrames={frames(end) - from}>
            {/* `extend` keeps the volume callback counting across loops instead of starting again. */}
            <Audio src={src(item.assetId)} loop={item.loop} loopVolumeCurveBehavior="extend"
              volume={(f) => (track === 'music' ? musicGain((from + f) / fps, item, end, speech, duckDb) : itemGain((from + f) / fps, item, end))} />
          </Sequence>
        );
      }))}
    </>
  );
};
