// The parts of the project document (engine/schema.mjs) that the composition reads.
export type Format = 'landscape' | 'portrait' | 'vertical' | 'square';
export type Box = {x: number; y: number; w: number; h: number};
export type Size = {width: number; height: number};
export type Anim = {type: string; easing?: string; seconds?: number};
export type TypeStyle = {family?: string; weight?: number; size?: number; color?: string; align?: 'left' | 'center' | 'right'};
export type ZoomKey = {t: number; scale?: number; x?: number; y?: number};

export type Layer = {
  id: string; type: string; assetId?: string; text?: string; highlight?: string[]; at?: number; duration?: number;
  in?: number; speed?: number; freezeAt?: number; volume?: number; muted?: boolean; box?: Box; crop?: Box; fit?: 'cover' | 'contain';
  focus?: {x: number; y: number}; zoom?: ZoomKey[]; opacity?: number; mask?: 'none' | 'circle' | 'rounded'; enter?: Anim; exit?: Anim;
  colorGrade?: string; scale?: number; rotation?: number; fadeIn?: number; fadeOut?: number; formats?: Partial<Record<Format, {box?: Box; crop?: Box; focus?: {x: number; y: number}; scale?: number; rotation?: number}>>;
  style?: TypeStyle;
  // Optional hints for drawn layers. The schema allows extra keys and older documents have none of them.
  color?: string; items?: string[]; character?: string; expression?: string; pose?: string; speaks?: boolean; variant?: string; count?: number; point?: {x: number; y: number};
};
export type NarrationLine = {id: string; text: string; at?: number; seconds?: number; voice?: string; speed?: number; delivery?: string; assetId?: string; pauseAfter?: number; muted?: boolean; volume?: number};
export type Scene = {id: string; duration: number; role?: string; title?: string; transitionIn?: {type: string; seconds?: number; audio?: boolean}; layers?: Layer[]; narration?: NarrationLine[]};
export type Asset = {id: string; kind: string; file: string; sha256?: string; width?: number; height?: number; duration?: number; hasAudio?: boolean};
export type AudioItem = {id: string; assetId: string; start?: number; gainDb?: number; fadeIn?: number; fadeOut?: number; loop?: boolean; muted?: boolean};
export type Doc = {
  brief: {export?: {resolution?: string; stems?: boolean; sizes?: Partial<Record<Format, {width: number; height: number}>>}; style?: string; captions?: {enabled?: boolean; position?: 'bottom' | 'middle' | 'top'; background?: string; uppercase?: boolean} & TypeStyle; narration?: {mode?: string}; brand?: {name?: string; colors?: Record<string, string>; font?: string; logoAssetId?: string; tagline?: string; cta?: string}};
  assets: Asset[];
  timeline: {fps: number; scenes: Scene[]};
  audio: {music?: AudioItem[]; sfx?: AudioItem[]; mix?: {duckDb?: number; targetLufs?: number; truePeakDb?: number}};
  transcripts?: Record<string, {segments: {start: number; end: number; text: string}[]}>;
};
export type Cue = {start: number; end: number; text: string};
