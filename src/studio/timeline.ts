// Turns an episode spec plus its recorded narration into frame numbers and subtitle times.
// Used by the video itself and by scripts/srt.mjs, so both always agree.
export type Cue = {text: string; start: number; end: number};
export type Take = {say: string; file: string; seconds: number; cues: Cue[]};
export type SceneSpec = {id: string; template: string; badge?: string; say?: string[]; seconds?: number; delaySeconds?: number; holdSeconds?: number; props: any};
/** When something happens: a phrase from the narration (optionally plus seconds), or [line, fraction of that line]. */
export type Moment = string | [string, number] | [number, number];
export type Spec = {episode: string; take: string; scenes: SceneSpec[]};
export type Narration = {voice: string; scenes: Record<string, Take[]>};
export type TimedScene = SceneSpec & {from: number; length: number; lines: (Take & {at: number; frames: number})[]};
type Timing = {leadSeconds: number; gapSeconds: number; tailSeconds: number};

/** Set when one scene is rendered on its own: whether it opens or closes the whole video. */
export type Part = {first: boolean; last: boolean};

export const buildTimeline = (spec: Spec, narration: Narration, fps: number, timing: Timing, part?: Part) => {
  let from = 0;
  const scenes: TimedScene[] = spec.scenes.map((scene, i) => {
    const takes = narration.scenes[scene.id] ?? [];
    const said = takes.map((t) => t.say).join('|');
    if ((scene.say ?? []).join('|') !== said) {
      throw new Error(`Narration for scene "${scene.id}" is out of date. Run: npm run narrate -- <spec file>`);
    }
    let t = (i === 0 && (part?.first ?? true) ? timing.leadSeconds : timing.gapSeconds / 2) + (scene.delaySeconds ?? 0);
    const lines = takes.map((take) => {
      const at = Math.round(t * fps);
      t += take.seconds + timing.gapSeconds;
      return {...take, at, frames: Math.round(take.seconds * fps)};
    });
    const last = i === spec.scenes.length - 1 && (part?.last ?? true);
    const seconds = lines.length ? t - timing.gapSeconds / 2 + (last ? timing.tailSeconds : 0) + (scene.holdSeconds ?? 0) : (scene.seconds ?? 4);
    const length = Math.round(seconds * fps);
    const timed = {...scene, from, length, lines};
    from += length;
    return timed;
  });
  return {scenes, frames: from};
};

// The frame, counted from the start of the scene, at which a moment happens.
export const momentFrame = (scene: TimedScene, moment: Moment, fps: number): number => {
  const [what, extra = 0] = typeof moment === 'string' ? [moment] : moment;
  if (typeof what === 'number') {
    const l = scene.lines[what];
    return l ? Math.round(l.at + l.frames * extra) : Math.round(scene.length * extra);
  }
  for (const line of scene.lines) {
    // Subtitle cues are the line split into pieces, so find the piece that holds the phrase.
    const joined = line.cues.map((c) => c.text).join(' ');
    let offset = joined.indexOf(what);
    if (offset < 0) continue;
    for (const c of line.cues) {
      if (offset <= c.text.length) return line.at + Math.round((c.start + (c.end - c.start) * (offset / (c.text.length + 1)) + extra) * fps);
      offset -= c.text.length + 1;
    }
  }
  throw new Error(`Scene "${scene.id}": the narration does not contain "${what}"`);
};
