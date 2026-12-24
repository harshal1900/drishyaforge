import type {Doc, Layer, NarrationLine} from '../src/timeline/types.ts';

export const narrationTimes: (doc: Doc) => {line: NarrationLine; sceneId: string; start: number; end: number}[];
export const isAudible: (doc: Doc, layer: Layer) => boolean;
export const isSilent: (line: NarrationLine) => boolean;
export const speechIntervals: (doc: Doc) => [number, number][];
export const ATTACK: number;
export const RELEASE: number;
