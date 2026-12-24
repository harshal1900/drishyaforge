// The parts of the project document (engine/schema.mjs) that the composition reads.
export type Format = 'landscape' | 'portrait' | 'vertical' | 'square';
export type Box = {x: number; y: number; w: number; h: number};
export type Size = {width: number; height: number};
export type Anim = {type: string; easing?: string; seconds?: number};
export type TypeStyle = {family?: string; weight?: number; size?: number; color?: string; align?: 'left' | 'center' | 'right'};
export type ZoomKey = {t: number; scale?: number; x?: number; y?: number};

export type Layer = {
  id: string; type: string; assetId?: string; text?: string; highlight?: string[]; at?: number; duration?: number;
  in?: number; speed?: number; ramp?: {t: number; speed: number}[]; freezeAt?: number; volume?: number; muted?: boolean; box?: Box; crop?: Box; fit?: 'cover' | 'contain';
  focus?: {x: number; y: number}; zoom?: ZoomKey[]; opacity?: number; mask?: 'none' | 'circle' | 'rounded' | 'rect' | 'ellipse' | {type: 'rect' | 'ellipse' | 'polygon' | 'feather'; box?: Box; crop?: Box; feather?: number; points?: {x: number; y: number}[]};
  grading?: {contrast?: number; brightness?: number; saturation?: number; temperature?: number}; blend?: {mode?: 'normal' | 'screen' | 'multiply' | 'overlay' | 'lighten' | 'darken'}; enter?: Anim; exit?: Anim;
  colorGrade?: string; scale?: number; rotation?: number; fadeIn?: number; fadeOut?: number; formats?: Partial<Record<Format, {box?: Box; crop?: Box; focus?: {x: number; y: number}; scale?: number; rotation?: number}>>;
  style?: TypeStyle;
  subjects?: {t: number; x: number; y: number; w: number; h: number}[];
  focusTrack?: {t: number; x: number; y: number}[]; stabilize?: {keys: {t: number; x: number; y: number}[]};
  actorId?: string;
  /** A `legacy` layer: one scene of a legacy episode (engine/legacy-layer.mjs). */
  legacy?: {template: string; props: any; badge?: string; transition?: string; first?: boolean; voiced?: boolean; dialogue?: any[]; cast?: any;
    takes?: {say: string; seconds: number; cues: {text: string; start: number; end: number}[]; mouth?: number[]; mouthRate?: number}[];
    style?: {colors?: Record<string, string>; typography?: Record<string, string | number>; background?: string}};
  // Optional hints for drawn layers. The schema allows extra keys and older documents have none of them.
  color?: string; items?: string[]; character?: string; expression?: string; pose?: string; speaks?: boolean; variant?: string; count?: number; point?: {x: number; y: number};
};
export type NarrationLine = {id: string; text: string; at?: number; seconds?: number; voice?: string; speed?: number; delivery?: string; assetId?: string; in?: number; out?: number; pauseAfter?: number; muted?: boolean; volume?: number; speakerId?: string; phrases?: {text: string; start: number; end: number}[]};
export type Scene = {id: string; duration: number; role?: string; title?: string; transitionIn?: {type: string; seconds?: number; audio?: boolean}; layers?: Layer[]; narration?: NarrationLine[];
  speakerId?: string | null; setId?: string; wardrobe?: Record<string, string>; lighting?: {color: string; opacity?: number; blend?: 'multiply' | 'screen' | 'soft-light'}[]; approximateMouth?: boolean; camera?: {shot?: string; track?: {t: number}[]}; actions?: {type: string; actorId?: string}[]; mouthCues?: {start: number; end: number; viseme: string}[];
  /** Set on a scene slice: what earlier scenes left behind. */
  carry?: {actors: Record<string, {offset: {x: number; y: number}}>; props: Record<string, {x: number; y: number}>}};
export type Asset = {id: string; kind: string; file: string; sha256?: string; width?: number; height?: number; duration?: number; hasAudio?: boolean};
export type AudioItem = {id: string; assetId: string; start?: number; gainDb?: number; fadeIn?: number; fadeOut?: number; loop?: boolean; muted?: boolean};
export type Doc = {
  brief: {export?: {resolution?: string; stems?: boolean; sizes?: Partial<Record<Format, {width: number; height: number}>>}; style?: string; captions?: {enabled?: boolean; position?: 'bottom' | 'middle' | 'top'; background?: string; uppercase?: boolean; speakerNames?: boolean} & TypeStyle; progressBar?: {from?: string; to?: string}; narration?: {mode?: string}; brand?: {name?: string; colors?: Record<string, string>; font?: string; logoAssetId?: string; tagline?: string; cta?: string}};
  assets: Asset[];
  timeline: {fps: number; scenes: Scene[]};
  cast?: {id: string; name?: string; captionColor?: string; rig?: string; palette?: unknown; wardrobe?: string[]}[]; characters?: {id: string}[]; sets?: ({id: string} & Record<string, unknown>)[];
  audio: {music?: AudioItem[]; sfx?: AudioItem[]; mix?: {duckDb?: number; targetLufs?: number; truePeakDb?: number}};
  transcripts?: Record<string, {segments: {start: number; end: number; text: string}[]}>;
};
export type Cue = {start: number; end: number; text: string; speaker?: string; speakerColor?: string};
