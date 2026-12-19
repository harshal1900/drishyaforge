// A "story" scene is a sequence of views: each gives one idea its own composition.
// Any tutorial can use them; all content comes from the episode spec.
import type {Moment} from '../studio/timeline';

export type Box = {x: number; y: number; w: number; h: number};
export type Area = {x: number; y: number; w: number; h: number};
export type Note = {at: Moment; text: string; accent?: string};
export type CodeSpec = {file: string; code: string; accent?: string; steps?: {at: Moment; lines: number[]}[]};

export type AppView = {
  view: 'app';
  /** Size of the full capture; boxes are fractions of it. */
  size: {width: number; height: number};
  shots: {file: string; width: number; height: number; at?: Moment; chip?: string}[];
  /** Where the camera looks. Without a box it shows the whole screen. */
  camera?: {at: Moment; box?: Box}[];
  /** Replaces `camera` in 16:9, where a whole tall screen would be too small to read. */
  wideCamera?: {at: Moment; box?: Box}[];
  rings?: {at: Moment; until?: Moment; box: Box; accent?: string; label?: string}[];
  click?: {at: Moment; box: Box};
  stamp?: Note;
};
/**
 * Supplied pictures and clips on one stage. Boxes are fractions: `box` places a layer on the stage, `crop` picks the part of the source.
 * `file` is relative to public/ (episodes/<id>/assets/…) and needs a record in the episode's assets/provenance.json.
 */
export type MediaLayer = {file: string; width: number; height: number; kind?: 'image' | 'video'; fit?: 'contain' | 'cover'; box?: Box; crop?: Box; at?: Moment; until?: Moment; startAt?: number; portrait?: {box?: Box; crop?: Box}};
export type MediaView = {view: 'media'; layers: MediaLayer[]; camera?: {at: Moment; box?: Box}[]; portraitCamera?: {at: Moment; box?: Box}[]};
export type CodeView = {view: 'code'; code: CodeSpec; note?: Note};
export type MapNode = {id: string; label: string; detail?: string; accent?: string};
export type MapView = {
  view: 'map';
  /** In order, top to bottom (4:5) or left to right (16:9). */
  nodes: MapNode[];
  messages?: {at: Moment; from: string; to: string; label: string; accent?: string}[];
  active?: {at: Moment; until?: Moment; node: string; detail?: string}[];
  banner?: Note;
  code?: CodeSpec;
  note?: Note;
};
export type CompareView = {view: 'compare'; sides: {at?: Moment; label: string; accent: string; points: string[]; code?: string}[]};
export type TreeView = {view: 'tree'; rows: {depth: number; label: string; detail?: string; accent?: string}[]; note?: Note};
export type HeadlineView = {view: 'headline'; big: string; sub?: string; small?: Note};
/** A value changed by a function inside the app, with the remote side left out of it. */
export type TransformView = {view: 'transform'; frame: string; input: string; fn: string; output: string; outside: {label: string; detail: string}; cues: {fn: Moment; output: Moment; outside: Moment}};
export type VideoView = {
  /** The part of the recording to show in 16:9 (fractions of its size). */
  wide?: Box;
  view: 'video'; file: string; width: number; height: number; startAt: number};

export type Beat = {at: Moment; heading: string; badge?: string} & (AppView | MediaView | CodeView | MapView | CompareView | TreeView | HeadlineView | TransformView | VideoView);
export type StoryProps = {beats: Beat[]};

export const MESSAGE_FRAMES = 30;
