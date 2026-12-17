// Profiles: checking them, layering overrides on them, and what they mean for sound. No files or React here.
import {allFormats, genres} from '../registry.ts';

export type Music = {enabled: boolean; track: string; volume: number; duckedVolume: number; fadeInSeconds: number; fadeOutSeconds: number; license?: Record<string, string>};
export type Video = {
  name: string; genre: string; description: string; audience: string; fiction?: boolean;
  duration: {targetSeconds: number; minSeconds?: number; maxSeconds?: number};
  formats: string[]; language: string; voice: {voice: string; speed: number; engine?: string};
  style: {background: 'grid' | 'plain'; colors: Record<string, string>; typography: Record<string, string | number>};
  pacing: {leadSeconds: number; gapSeconds: number; tailSeconds: number};
  transition: 'zoom' | 'fade' | 'slide' | 'cut';
  captions: {enabled: boolean; position: 'bottom' | 'top'; size: number; speakerNames: boolean};
  audio: {music: Music; effects: {enabled: boolean; volume: number}};
};

export const generatedTracks: Record<string, string> = {calm: 'music.wav', playful: 'music-playful.wav'};

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Objects are combined key by key; lists and plain values are replaced. */
export const merge = <T>(base: T, over: any): T => {
  if (!isObject(base) || !isObject(over)) return (over === undefined ? base : over) as T;
  const out: Record<string, any> = {...base};
  for (const [k, v] of Object.entries(over)) out[k] = merge(out[k], v);
  return out as T;
};

export const videoProblems = (v: any): string[] => {
  const problems: string[] = [];
  const need = (ok: unknown, message: string) => ok || problems.push(message);
  const within = (n: unknown, min: number, max: number) => typeof n === 'number' && n >= min && n <= max;
  const known = ['name', 'genre', 'description', 'audience', 'fiction', 'duration', 'formats', 'language', 'voice', 'style', 'pacing', 'transition', 'captions', 'audio'];
  for (const k of Object.keys(v ?? {})) need(known.includes(k), `unknown setting "${k}"`);
  need(genres[v?.genre], `genre must be one of ${Object.keys(genres).join(', ')}`);
  need(typeof v?.audience === 'string' && v.audience, 'audience is missing');
  need(within(v?.duration?.targetSeconds, 3, 3600), 'duration.targetSeconds must be 3 to 3600');
  need((v?.duration?.minSeconds ?? 0) <= (v?.duration?.maxSeconds ?? 3600), 'duration.minSeconds is above maxSeconds');
  need(v?.formats?.length && v.formats.every((f: string) => allFormats.includes(f)), `formats must be from ${allFormats.join(', ')}`);
  need(/^[a-z]{2}/.test(v?.language ?? ''), 'language must be a code such as "en"');
  need(within(v?.voice?.speed, 0.5, 2), 'voice.speed must be 0.5 to 2');
  need(['grid', 'plain'].includes(v?.style?.background), 'style.background must be grid or plain');
  for (const k of ['leadSeconds', 'gapSeconds', 'tailSeconds']) need(within(v?.pacing?.[k], 0, 5), `pacing.${k} must be 0 to 5`);
  need(['zoom', 'fade', 'slide', 'cut'].includes(v?.transition), 'transition must be zoom, fade, slide or cut');
  need(typeof v?.captions?.enabled === 'boolean' && ['bottom', 'top'].includes(v?.captions?.position) && within(v?.captions?.size, 26, 80), 'captions need enabled, position (bottom/top) and size (26 to 80)');
  const m = v?.audio?.music;
  need(typeof m?.enabled === 'boolean', 'audio.music.enabled must be true or false');
  need(within(m?.volume, 0, 1) && within(m?.duckedVolume, 0, 1) && m.duckedVolume <= m.volume, 'music volumes must be 0 to 1, with duckedVolume not above volume');
  need(within(m?.fadeInSeconds, 0, 10) && within(m?.fadeOutSeconds, 0, 10), 'music fades must be 0 to 10 seconds');
  need(generatedTracks[m?.track] || /^file:assets\/[\w.-]+\.(wav|mp3|m4a)$/.test(m?.track ?? ''), `music.track must be ${Object.keys(generatedTracks).join(', ')} or file:assets/<name>`);
  if (m?.enabled && String(m.track).startsWith('file:')) for (const k of ['title', 'author', 'source', 'license']) need(m.license?.[k], `your music file needs license.${k}`);
  need(typeof v?.audio?.effects?.enabled === 'boolean' && within(v?.audio?.effects?.volume, 0, 1), 'audio.effects needs enabled and volume');
  return problems;
};

export const musicFile = (episode: string, track: string) => (track.startsWith('file:') ? `episodes/${episode}/${track.slice(5)}` : `shared/audio/${generatedTracks[track]}`);

const ramp = (x: number, from: number, to: number) => (to <= from ? (x >= to ? 1 : 0) : Math.min(1, Math.max(0, (x - from) / (to - from))));
/** Music volume at a frame: faded in and out, and lowered while anyone speaks. */
export const musicVolume = (f: number, speaking: number[][], frames: number, fps: number, m: Omit<Music, 'enabled' | 'track'>) => {
  const near = Math.max(0, ...speaking.map(([a, b]) => Math.min(ramp(f, a - 10, a), 1 - ramp(f, b, b + 14))));
  const fade = Math.min(ramp(f, 0, Math.round(m.fadeInSeconds * fps)), 1 - ramp(f, frames - Math.round(m.fadeOutSeconds * fps), frames - 1));
  return fade * (m.volume + (m.duckedVolume - m.volume) * near);
};
