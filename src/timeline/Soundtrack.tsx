// The whole soundtrack, placed on absolute time so loops and ducking are continuous across scenes.
import {Audio, Sequence, staticFile, useVideoConfig} from 'remotion';
import {duckGain, fadeGain, isAudible, isSilent, itemEnd, itemGain, musicGain, narrationTimes, speechIntervals} from './audio';
import {sceneFrames, totalFrames} from './plan';
import type {Doc} from './types';

export const Soundtrack = ({doc, files}: {doc: Doc; files: Record<string, string>}) => {
  const {fps} = useVideoConfig();
  const total = totalFrames(doc) / fps;
  const speech = speechIntervals(doc);
  const narrated = narrationTimes(doc).filter((n) => n.line.assetId && !isSilent(n.line)).map((n): [number, number] => [n.start, n.end]);
  const duckDb = doc.audio.mix?.duckDb ?? -12;
  const asset = (id: string) => doc.assets.find((a) => a.id === id);
  const src = (id: string) => {
    if (!files[id]) throw new Error(`No staged file for asset "${id}"`);
    return staticFile(files[id]);
  };
  const frames = (seconds: number) => Math.round(seconds * fps);
  return (
    <>
      {sceneFrames(doc).flatMap(({scene, from, frames: length}) => (scene.layers ?? []).filter((l) => isAudible(doc, l)).map((l) => {
        const at = frames(l.at ?? 0);
        const slot = Math.min(length - at, l.duration === undefined ? length - at : frames(l.duration));
        // An inserted clip's own sound gives way to narration; footage that is the speech does not.
        const ducks = !doc.transcripts?.[l.assetId!] && doc.brief.narration?.mode !== 'original';
        const level = l.volume ?? 1;
        const gain = (f: number) => level * fadeGain(f / fps, slot / fps, l.fadeIn, l.fadeOut);
        return slot > 0 && (
          <Sequence key={l.id} from={from + at} durationInFrames={slot}>
            <Audio src={src(l.assetId!)} trimBefore={frames(l.in ?? 0)} playbackRate={l.speed ?? 1} volume={ducks ? (f) => gain(f) * duckGain((from + at + f) / fps, narrated, duckDb) : l.fadeIn || l.fadeOut ? gain : level} />
          </Sequence>
        );
      }))}
      {narrationTimes(doc).filter((n) => n.line.assetId && !isSilent(n.line)).map((n) => (
        <Sequence key={n.line.id} from={frames(n.start)}><Audio src={src(n.line.assetId!)} volume={n.line.volume ?? 1} /></Sequence>
      ))}
      {(['music', 'sfx'] as const).flatMap((track) => (doc.audio[track] ?? []).map((item) => {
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
